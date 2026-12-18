import { format } from "date-fns";
import Link from "next/link";
import { after } from "next/server";

import { AdminShell } from "@/components/admin/admin-shell";
import { ContactBadgesProvider } from "@/components/admin/contact-badges";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { venueDay } from "@/lib/dates/event-dates";
import { appConfig } from "@/lib/env";
import { getEventFlagsByOpportunityIds } from "@/lib/admin/events";
import {
  collectGroupTypes,
  opportunitiesVisibleTo,
  type OpportunityFilters,
  parseOpportunityFilters,
  type ViewScope,
} from "@/lib/admin/event-filters";
import {
  buildOpportunityBadges,
  type OpportunityPhase,
} from "@/lib/admin/opportunity-badges";
import { canAssignCoordinators } from "@/lib/admin/roles";
import { getUserRole } from "@/lib/admin/users";
import { listGhlUsers, type GhlUser } from "@/lib/ghl/location-data";
import { getStoredContactBadges } from "@/lib/ghl/badge-cache";
import { fetchContactsDnd } from "@/lib/ghl/contacts";
import {
  isConversationActivitySettled,
  readConversationActivity,
  scheduleConversationChecks,
  syncConversationActivity,
} from "@/lib/ghl/conversation-activity";
import { getContactsWithNewReplies } from "@/lib/ghl/replies";
import {
  fetchConfiguredPipeline,
  listWonOpportunities,
  searchPipelineOpportunities,
  type GhlPipelineOpportunity,
  describePipelineProblem,
} from "@/lib/ghl/opportunities";
import { getActiveFollowUpPauses } from "@/lib/ghl/follow-up-pauses";
import {
  getCoordinatorColors,
  UNASSIGNED_COLOR,
} from "@/lib/admin/coordinator-colors";
import { stageMoveNotice } from "@/lib/ghl/stage-move";
import { resolveViewScope } from "@/lib/admin/current-coordinator";
import {
  DEFAULT_WON_RANGE,
  filterWonRows,
  resolveWonRange,
  WON_QUICK_RANGES,
  WON_ROWS_PER_VIEW,
} from "@/lib/admin/won-range";
import { requireStaffUser } from "@/lib/admin/session";

import {
  PipelineBoard,
  type BoardCoordinator,
  type BoardStage,
} from "./pipeline-board";

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

function formatEventDate(date: string | null): string {
  return date ? format(new Date(`${date}T00:00:00`), "MMM d, yyyy") : "—";
}

// What each pipeline stage means for a coordinator: what already happened
// (much of it automatic) and what to do next. Keyed by the stage's name in
// GHL, so renaming a stage there needs a matching update here; unknown
// stages get the generic line.
const STAGE_GUIDES: Record<string, { happened: string; next: string }> = {
  "new inquiry": {
    happened:
      "The contact submitted the inquiry form (or a coordinator took the inquiry by phone on the New inquiry page). GoHighLevel created the opportunity and the portal created a draft event for each one — you'll find it under Events and in the Linked Event list when reserving rooms.",
    next:
      "Reach out from the chat bubble and move the opportunity to Contacted with the card's move button, or hold rooms right away from the Room Calendar or Events page; saving a reservation moves it to Planning automatically. Spoke to them by phone? Use the pause button on the card so GHL's automated follow-ups stop.",
  },
  contacted: {
    happened:
      "Someone has been in touch with the contact and is gathering dates, headcount, and what they want to do.",
    next:
      "Keep the conversation going from the chat bubble; pause follow-ups from the card if you're talking by phone. Once dates are settled, reserve rooms from the Room Calendar or Events page and pick the coordinator; saving moves the opportunity to Planning and assigns it to that coordinator.",
  },
  planning: {
    happened:
      "Rooms are held or booked and a coordinator is assigned. The draft event is ready to work.",
    next:
      "Open the event page to confirm room bookings, fill in the event summary, and build the proposal in PandaDoc. Once it's approved, send the link from the chat bubble with a Proposal snippet; that moves the opportunity to Proposal Sent automatically.",
  },
  "proposal sent": {
    happened:
      "The proposal link went to the client, and GHL's proposal follow-up chase has started. The link appears on the event page and in the client portal once GHL records it.",
    next:
      "Follow up from the chat bubble. When they're ready, send the contract from the event page's Contracts tab; a signed contract moves the opportunity to Booked automatically.",
  },
  booked: {
    happened:
      "The contract is signed and the event value is written back to the opportunity.",
    next:
      "Launch the client's portal from the bottom of the event page so they can work their checklist, then review vendor and upload submissions as they come in. Mark the opportunity Won in GHL after the event.",
  },
  lost: {
    happened: "The inquiry didn't go ahead.",
    next:
      "Nothing further happens in the portal. The draft event stays under Events until it's archived.",
  },
  other: {
    happened:
      "These opportunities sit in a stage that was removed from the pipeline in GHL.",
    next: "Move each one to a current stage with the card's move button so it shows up under the right tab.",
  },
};

const DEFAULT_STAGE_GUIDE = {
  happened: "This stage is managed in GoHighLevel; the portal mirrors it here.",
  next: "Use the chat, notes, and tasks buttons on each card to work the contact.",
};

function stageGuide(name: string) {
  return STAGE_GUIDES[name.trim().toLowerCase()] ?? DEFAULT_STAGE_GUIDE;
}

type AdminOpportunitiesPageProps = {
  searchParams: Promise<{
    tab?: string;
    stage?: string;
    q?: string;
    range?: string;
    from?: string;
    to?: string;
    coordinator?: string;
    min_guests?: string;
    max_guests?: string;
    type?: string;
    show?: string;
  }>;
};

export default async function AdminOpportunitiesPage({
  searchParams,
}: AdminOpportunitiesPageProps) {
  const staff = await requireStaffUser();
  const { user } = staff;

  const params = await searchParams;
  const tab = params.tab === "won" ? "won" : "pipeline";
  const isAdmin = getUserRole(user) === "admin";
  // The whole pipeline, or one coordinator's opportunities (assigned to
  // their GHL user), by the top bar's choice (opportunitiesVisibleTo).
  // Only managers can assign coordinators from the cards.
  const viewer = await resolveViewScope(staff);
  const coordinatorWithoutMatch = !viewer.everyone && !viewer.me?.ghlUserId;

  return (
    <AdminShell
      actions={
        <ButtonLink href="/admin/inquiries/new" variant="primary">
          New inquiry
        </ButtonLink>
      }
      description={
        viewer.everyone
          ? "The GoHighLevel opportunity pipeline and its history, viewed from the portal. GHL remains the system of record — manage stages and contacts there."
          : `${viewer.whose} opportunities from the GoHighLevel pipeline, and their history. GHL remains the system of record — manage stages and contacts there.`
      }
      title="Opportunities"
      userEmail={user.email}
    >
      <nav
        aria-label="Opportunity views"
        className="flex gap-6 border-b border-slate-200"
      >
        {[
          { key: "pipeline", label: "Pipeline", href: "/admin/opportunities" },
          { key: "won", label: "Won", href: "/admin/opportunities?tab=won" },
        ].map((view) => (
          <Link
            aria-current={tab === view.key ? "page" : undefined}
            className={`-mb-px border-b-2 pb-3 text-sm font-semibold transition ${
              tab === view.key
                ? "border-slate-950 text-slate-950"
                : "border-transparent text-slate-500 hover:text-slate-950"
            }`}
            href={view.href}
            key={view.key}
          >
            {view.label}
          </Link>
        ))}
      </nav>

      {coordinatorWithoutMatch ? (
        <EmptyState
          description={
            viewer.own
              ? "Your login doesn't match a GoHighLevel user, so no opportunities can be shown. Ask a manager to check that your GHL staff user has the same email address as your portal login, or switch who you're viewing in the top bar."
              : "This coordinator's login doesn't match a GoHighLevel user, so their opportunities can't be picked out. Switch who you're viewing in the top bar."
          }
          title="No coordinator match"
        />
      ) : tab === "pipeline" ? (
        <PipelineView
          canAssign={canAssignCoordinators(staff.role)}
          filters={parseOpportunityFilters(params)}
          query={params.q ?? ""}
          showValues={isAdmin}
          stageParam={params.stage}
          viewer={viewer}
        />
      ) : (
        <WonView params={params} showValues={isAdmin} viewer={viewer} />
      )}
    </AdminShell>
  );
}

type OpportunityViewer = ViewScope;

function coordinatorNameById(users: GhlUser[], userId: string | null) {
  return userId
    ? (users.find((user) => user.id === userId)?.name ?? null)
    : null;
}

// Where a stage sits in the deal's life, for the card badges: Booked and
// Lost by id or name, every other stage (renamed or removed ones included)
// counts as still selling.
function stagePhase(stage: { key: string; name: string }): OpportunityPhase {
  const name = stage.name.trim().toLowerCase();
  if (stage.key === appConfig.ghl.bookedStageId || name === "booked") {
    return "booked";
  }
  return name === "lost" ? "lost" : "sales";
}

// Open opportunities, one pipeline stage at a time: a row of stage tabs
// (with counts) above a full-width card grid for the chosen stage. A
// column-per-stage board forced sideways scrolling and long columns once
// the pipeline filled up (140-250 open in season); a single stage across
// the whole screen keeps every card visible on a desktop. The search term
// and filters are applied client-side in the board; this view only reads
// them from the URL so the first render already matches.
async function PipelineView({
  canAssign,
  filters,
  query,
  showValues,
  stageParam,
  viewer,
}: {
  canAssign: boolean;
  filters: OpportunityFilters;
  query: string;
  showValues: boolean;
  stageParam: string | undefined;
  viewer: OpportunityViewer;
}) {
  // Two waves: what GHL says is open (the pipeline and users are cached
  // for a few minutes), then everything keyed by those cards, at once.
  // The conversation sync runs after the page is sent: it records who wrote
  // last in every conversation that changed since the last view (one GHL
  // request, most views), so a reply that just arrived shows on the next
  // view. It never throws.
  after(() => syncConversationActivity());
  const [pipeline, allOpportunities, ghlUsers] = await Promise.all([
    fetchConfiguredPipeline(),
    searchPipelineOpportunities("open"),
    listGhlUsers(),
  ]);
  // Scoped before anything is counted, so stage counts, new-reply dots and
  // the legend only ever reflect what this user may see.
  const opportunities = opportunitiesVisibleTo(allOpportunities, viewer);

  if (!pipeline) {
    const problem = await describePipelineProblem();
    return (
      <EmptyState
        description={`The pipeline could not be loaded from GoHighLevel. ${problem}`}
        title="Pipeline unavailable"
      />
    );
  }

  const byStage = new Map<string, GhlPipelineOpportunity[]>(
    pipeline.stages.map((stage) => [stage.id, []]),
  );
  // Opportunities in stages that were removed from the pipeline still count;
  // they get a trailing "Other" tab instead of disappearing.
  const orphaned: GhlPipelineOpportunity[] = [];

  for (const opportunity of opportunities) {
    const bucket = opportunity.pipelineStageId
      ? byStage.get(opportunity.pipelineStageId)
      : undefined;
    if (bucket) {
      bucket.push(opportunity);
    } else {
      orphaned.push(opportunity);
    }
  }

  const stages = [
    ...pipeline.stages.map((stage) => ({
      key: stage.id,
      name: stage.name,
      items: byStage.get(stage.id) ?? [],
    })),
    ...(orphaned.length > 0
      ? [{ key: "orphaned", name: "Other", items: orphaned }]
      : []),
  ];

  // An unknown or missing stage in the URL lands on the first stage, so a
  // stale bookmark never shows an empty page.
  const activeStage =
    stages.find((stage) => stage.key === stageParam) ?? stages[0] ?? null;

  // Everything the cards show beyond the opportunity itself comes from local
  // tables — no GHL calls per card, at any pipeline size. Note/task counts
  // are whatever the drawers last saw; "New reply" flags are pushed by a GHL
  // workflow (see src/lib/ghl/replies.ts) and read for every stage so the
  // tabs can show where new replies are. Who wrote last comes from
  // ghl_conversation_activity, just synced above; contacts it can't settle
  // yet are looked up after the page is sent.
  const allContactIds = opportunities
    .map((opportunity) => opportunity.contact?.id)
    .filter((id): id is string => Boolean(id));
  const visibleContactIds = (activeStage?.items ?? [])
    .map((opportunity) => opportunity.contact?.id)
    .filter((id): id is string => Boolean(id));
  // Do Not Disturb is the one live GHL read here: one contact search per 100
  // cards on screen (fetchContactsDnd), so the badge is current.
  // Filter dropdowns offer only what the pipeline holds: coordinators with
  // an open opportunity (not every GHL user) and the Inquiry Types in use.
  const assignedIds = new Set(
    opportunities
      .map((opportunity) => opportunity.assignedTo)
      .filter((id): id is string => Boolean(id)),
  );
  const [
    badges,
    pauses,
    eventFlags,
    newReplyContactIds,
    conversations,
    dnd,
    coordinatorColors,
  ] = await Promise.all([
      getStoredContactBadges(visibleContactIds),
      getActiveFollowUpPauses(visibleContactIds),
      getEventFlagsByOpportunityIds(
        (activeStage?.items ?? []).map((opportunity) => opportunity.id),
      ),
      getContactsWithNewReplies(allContactIds),
      readConversationActivity(allContactIds),
      fetchContactsDnd(visibleContactIds),
      // Every coordinator has a color of their own, kept from view to view.
      // GHL's coordinator list goes first so first-time colors follow it,
      // the same order the Coordinator Assignments calendar uses.
      getCoordinatorColors([
        ...ghlUsers.filter((user) => user.role === "user").map((user) => user.id),
        ...assignedIds,
      ]),
    ]);
  scheduleConversationChecks(visibleContactIds, allContactIds, conversations);

  if (!activeStage) {
    return (
      <EmptyState
        description="The GoHighLevel pipeline has no stages yet. Add stages in GHL and they will appear here as tabs."
        title="No pipeline stages"
      />
    );
  }

  // Status badges for the cards on screen (the other stages' cards aren't
  // drawn until their tab is opened).
  const requestedAt = new Date();
  const today = venueDay(requestedAt);
  const firstStageId = pipeline.stages[0]?.id ?? null;
  const badgesFor = (
    stage: (typeof stages)[number],
    opportunity: GhlPipelineOpportunity,
  ) => {
    if (stage.key !== activeStage.key) return [];
    const flags = eventFlags.get(opportunity.id) ?? null;
    const contactId = opportunity.contact?.id ?? null;
    const conversation = contactId ? conversations.get(contactId) : undefined;
    return buildOpportunityBadges({
      now: requestedAt.getTime(),
      today,
      stageName: stage.name,
      phase: stagePhase(stage),
      isFirstStage: stage.key === firstStageId,
      createdAt: opportunity.createdAt,
      lastStageChangeAt: opportunity.lastStageChangeAt,
      eventDate: opportunity.eventDate,
      eventEndDate: flags?.eventEndDate ?? null,
      inquirySource: flags?.inquirySource ?? null,
      expedited: flags?.expedited ?? false,
      paused: Boolean(contactId && pauses.has(contactId)),
      contactTags: opportunity.contactTags,
      doNotContact: contactId ? (dnd.get(contactId) ?? null) : null,
      conversation: isConversationActivitySettled(conversation)
        ? {
            lastHumanAt: conversation.lastHumanAt,
            lastHumanDirection: conversation.lastHumanDirection,
            lastAutomatedAt: conversation.lastAutomatedAt,
          }
        : null,
    });
  };

  const boardStages: BoardStage[] = stages.map((stage) => ({
    key: stage.key,
    name: stage.name,
    guide: stageGuide(stage.name),
    items: stage.items.map((opportunity) => ({
      id: opportunity.id,
      name: opportunity.name,
      monetaryValue: opportunity.monetaryValue,
      eventDate: opportunity.eventDate,
      coordinatorId: opportunity.assignedTo,
      coordinatorName: coordinatorNameById(ghlUsers, opportunity.assignedTo),
      guestCount: opportunity.guestCount,
      inquiryType: opportunity.inquiryType,
      createdAt: opportunity.createdAt,
      inquiry: opportunity.inquiry,
      contact: opportunity.contact,
      badges: badgesFor(stage, opportunity),
    })),
  }));

  const coordinators: BoardCoordinator[] = ghlUsers
    .filter((user) => assignedIds.has(user.id))
    .map((user) => ({
      id: user.id,
      name: user.name,
      color: coordinatorColors.get(user.id) ?? UNASSIGNED_COLOR,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const groupTypes = collectGroupTypes(opportunities);
  // Everyone the coordinator tab on a card can assign: GHL coordinators
  // (ACCOUNT-USER), the same people the other coordinator pickers offer.
  const assignableCoordinators: BoardCoordinator[] = ghlUsers
    .filter((user) => user.role === "user")
    .map((user) => ({
      id: user.id,
      name: user.name,
      color: coordinatorColors.get(user.id) ?? UNASSIGNED_COLOR,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <ContactBadgesProvider badges={badges}>
      <PipelineBoard
        activeKey={activeStage.key}
        assignableCoordinators={canAssign ? assignableCoordinators : null}
        coordinators={coordinators}
        eventFlags={Object.fromEntries(eventFlags)}
        groupTypes={groupTypes}
        initialFilters={filters}
        initialQuery={query}
        newReplyContactIds={newReplyContactIds}
        pauses={Object.fromEntries(
          [...pauses.entries()].map(([contactId, pause]) => [
            contactId,
            { pausedAt: pause.pausedAt, pausedBy: pause.pausedBy, reason: pause.reason },
          ]),
        )}
        moveTargets={pipeline.stages.map((stage) => ({
          key: stage.id,
          name: stage.name,
          notice: stageMoveNotice(stage, appConfig.ghl.bookedStageId ?? null),
        }))}
        showValues={showValues}
        stages={boardStages}
      />
    </ContactBadgesProvider>
  );
}

// Won opportunities as a contact list, filterable by when the event happened
// (Date of Interest). Opens on the past year; "All time" is one click away.
// The list comes from a five-minute cache of up to 3,000 won opportunities
// (listWonOpportunities), and draws WON_ROWS_PER_VIEW rows before a
// "Show all" link.
async function WonView({
  params,
  showValues,
  viewer,
}: {
  params: { range?: string; from?: string; to?: string; show?: string };
  showValues: boolean;
  viewer: OpportunityViewer;
}) {
  const range = resolveWonRange(params, venueDay(new Date()));
  const hasCustomRange = range.quickKey === null;
  const { from, to } = range;
  const filtering = Boolean(from || to);

  const list = await listWonOpportunities();
  const won = opportunitiesVisibleTo(list?.rows ?? [], viewer);
  const rows = filterWonRows(won, range);
  const showAll = params.show === "all";
  const shownRows = showAll ? rows : rows.slice(0, WON_ROWS_PER_VIEW);
  const showAllHref = `/admin/opportunities?${new URLSearchParams({
    tab: "won",
    ...(hasCustomRange
      ? { ...(from ? { from } : {}), ...(to ? { to } : {}) }
      : { range: range.quickKey ?? DEFAULT_WON_RANGE }),
    show: "all",
  }).toString()}`;

  return (
    <>
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div
          aria-label="Quick ranges"
          className="flex gap-1 rounded-lg bg-slate-100 p-1"
          role="group"
        >
          {WON_QUICK_RANGES.map((quick) => (
            <QuickRangeLink
              active={range.quickKey === quick.key}
              href={`/admin/opportunities?tab=won&range=${quick.key}`}
              key={quick.key}
              label={quick.label}
            />
          ))}
          <QuickRangeLink
            active={range.quickKey === "all"}
            href="/admin/opportunities?tab=won&range=all"
            label="All time"
          />
        </div>
        <form className="flex flex-wrap items-end gap-3" method="get">
          <input name="tab" type="hidden" value="won" />
          <label className="grid gap-1 text-xs font-semibold text-slate-500">
            Event date from
            <input
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800"
              defaultValue={hasCustomRange ? (from ?? "") : ""}
              name="from"
              type="date"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-slate-500">
            Event date to
            <input
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800"
              defaultValue={hasCustomRange ? (to ?? "") : ""}
              name="to"
              type="date"
            />
          </label>
          <button
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
            type="submit"
          >
            Apply
          </button>
        </form>
        <p className="w-full text-xs text-slate-500 sm:ml-auto sm:w-auto">
          {filtering
            ? `Showing events ${from ? `from ${formatEventDate(from)}` : ""}${from && to ? " " : ""}${to ? `through ${formatEventDate(to)}` : ""}.`
            : "Showing every won opportunity."}
          {list ? ` Updated from GoHighLevel every few minutes.` : ""}
        </p>
      </div>

      {list === null ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Won opportunities could not be loaded from GoHighLevel just now. Reload the page to try again.
        </p>
      ) : list.truncated ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          GoHighLevel holds more than {list.rows.length.toLocaleString("en-US")} won
          opportunities; only the first {list.rows.length.toLocaleString("en-US")} it
          returned are listed, so some events may be missing here. GoHighLevel itself
          has the full list.
        </p>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState
          description={
            filtering
              ? "No won opportunities have an event date in this range."
              : "Won opportunities from the GoHighLevel pipeline will appear here."
          }
          title="No past events found"
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 type-label text-slate-500">
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Event date</th>
                {showValues ? (
                  <th className="px-4 py-3 text-right">Value</th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {shownRows.map((opportunity) => (
                <tr
                  className="border-b border-slate-100 last:border-b-0"
                  key={opportunity.id}
                >
                  <td className="px-4 py-3 align-top">
                    <p className="font-semibold text-slate-950">
                      {opportunity.contact?.name || "Unnamed contact"}
                    </p>
                    {opportunity.contact?.email ? (
                      <p className="text-xs text-slate-500">
                        {opportunity.contact.email}
                      </p>
                    ) : null}
                    {opportunity.contact?.phone ? (
                      <p className="text-xs text-slate-500">
                        {opportunity.contact.phone}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 align-top text-slate-700">
                    {opportunity.name || "Untitled opportunity"}
                  </td>
                  <td className="px-4 py-3 align-top whitespace-nowrap text-slate-700">
                    {formatEventDate(opportunity.eventDate)}
                  </td>
                  {showValues ? (
                    <td className="px-4 py-3 text-right align-top whitespace-nowrap text-slate-700">
                      {opportunity.monetaryValue
                        ? currency.format(opportunity.monetaryValue)
                        : "—"}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          {shownRows.length < rows.length ? (
            <div className="border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
              Showing {shownRows.length} of {rows.length}.{" "}
              <Link className="font-semibold text-slate-950 underline" href={showAllHref}>
                Show all
              </Link>
            </div>
          ) : null}
        </div>
      )}
    </>
  );
}

function QuickRangeLink({
  active,
  href,
  label,
}: {
  active: boolean;
  href: string;
  label: string;
}) {
  return (
    <Link
      aria-current={active ? "true" : undefined}
      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
        active
          ? "bg-slate-100 text-slate-950"
          : "text-slate-600 hover:text-slate-950"
      }`}
      href={href}
    >
      {label}
    </Link>
  );
}
