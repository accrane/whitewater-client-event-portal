import { notFound } from "next/navigation";

import { AdminShell } from "@/components/admin/admin-shell";
import { ContactConversationsButton } from "@/components/admin/contact-conversations";
import { EventTabs } from "@/components/admin/event-tabs";
import { Button, ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { StatusBadge } from "@/components/ui/status-badge";
import { syncEventContracts } from "@/lib/admin/contracts";
import type {
  CoordinatorStep,
  CoordinatorStepGroup,
} from "@/lib/admin/coordinator-steps";
import {
  loadCoordinatorSteps,
  type StepReviewCounts,
} from "@/lib/admin/coordinator-steps-data";
import { getAdminEventById } from "@/lib/admin/events";
import { canAssignCoordinators } from "@/lib/admin/roles";
import { requireStaffUser } from "@/lib/admin/session";
import {
  formatDayLabel,
  formatEventDates,
  normalizeEventEnd,
  toIsoDate,
  VENUE_TIME_ZONE,
} from "@/lib/dates/event-dates";
import { syncEventFromGhl } from "@/lib/ghl/event-sync";

import { clearStepAction, markStepAction } from "./actions";

type AdminEventStepsPageProps = {
  params: Promise<{ eventId: string }>;
};

const MARK_DATE_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: VENUE_TIME_ZONE,
});

// Coordinator Steps tab: where this event is in the sales process and the
// one thing to do next. Steps and rules: src/lib/admin/coordinator-steps.ts.
export default async function AdminEventStepsPage({
  params,
}: AdminEventStepsPageProps) {
  const staff = await requireStaffUser();
  const { user } = staff;
  const { eventId } = await params;

  // Same refresh as the Event Details tab, so the steps read current GHL
  // and PandaDoc data; both degrade quietly.
  await Promise.all([syncEventFromGhl(eventId), syncEventContracts(eventId)]);

  const event = await getAdminEventById(eventId);
  if (!event) {
    notFound();
  }

  const { steps, review, marksAvailable } = await loadCoordinatorSteps(event);
  const eventStart = toIsoDate(event.eventDate);
  const eventDates = formatEventDates(
    eventStart,
    normalizeEventEnd(eventStart, event.eventEndDate),
  );

  const context: StepContext = {
    eventId: event.id,
    contactId: event.ghlContactId,
    contactName: event.contactName,
    canAssign: canAssignCoordinators(staff.role),
    marksAvailable,
    review,
  };

  return (
    <AdminShell
      actions={<EventTabs current="steps" eventId={event.id} event={event} />}
      backHref="/admin/events"
      backLabel="Back to events"
      description={[
        eventDates || "No date set",
        event.coordinatorName
          ? `Coordinator: ${event.coordinatorName}`
          : "No coordinator assigned",
      ].join(" · ")}
      meta={
        <>
          {event.expedited ? (
            <StatusBadge tone="danger">Expedited</StatusBadge>
          ) : null}
          {event.inquirySource === "phone" ? (
            <StatusBadge tone="neutral">Phone inquiry</StatusBadge>
          ) : null}
          {event.inquirySource === "salesforce" ? (
            <StatusBadge tone="info">From Salesforce</StatusBadge>
          ) : null}
        </>
      }
      title={event.eventName}
      userEmail={user.email}
    >
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="type-label text-slate-500">
            Coordinator steps · {steps.done} of {steps.total} done
          </p>
        </div>
        <div
          aria-label={`${steps.done} of ${steps.total} steps done`}
          aria-valuemax={steps.total}
          aria-valuemin={0}
          aria-valuenow={steps.done}
          className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200"
          role="progressbar"
        >
          <div
            className="h-full rounded-full bg-emerald-600"
            style={{
              width: `${steps.total ? (steps.done / steps.total) * 100 : 0}%`,
            }}
          />
        </div>

        {steps.next ? (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="type-label text-slate-500">Next step</p>
                <StepDeadline step={steps.next} />
              </div>
              <h2 className="mt-1 text-xl font-semibold text-slate-950">
                {steps.next.label}
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
                {steps.next.detail}
              </p>
            </div>
            <StepActionControl context={context} step={steps.next} />
          </div>
        ) : (
          <p className="mt-5 text-sm leading-6 text-slate-700">
            Every step is done. Nothing is waiting on you for this event.
          </p>
        )}
      </section>

      {!marksAvailable ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Steps can&apos;t be ticked by hand yet: the database update for this
          tab hasn&apos;t been applied. Everything else here is current.
        </p>
      ) : null}

      <div className="space-y-4">
        {steps.groups.map((group, index) => (
          <StepGroupSection
            context={context}
            group={group}
            key={group.key}
            number={index + 1}
          />
        ))}
      </div>

      <p className="text-sm leading-6 text-slate-500">
        Send client emails and texts from Conversations. Anything sent from
        your own mailbox isn&apos;t recorded, so its step won&apos;t tick
        itself.
      </p>
    </AdminShell>
  );
}

type StepContext = {
  eventId: string;
  contactId: string | null;
  contactName: string | null;
  canAssign: boolean;
  marksAvailable: boolean;
  review: StepReviewCounts;
};

function StepGroupSection({
  context,
  group,
  number,
}: {
  context: StepContext;
  group: CoordinatorStepGroup;
  number: number;
}) {
  const complete = group.total > 0 && group.done === group.total;

  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 sm:px-6">
        <h2 className="text-lg font-semibold text-slate-950">
          {number}. {group.label}
        </h2>
        <p className="type-label text-slate-500">
          {complete ? "Done · " : ""}
          {group.done} of {group.total}
        </p>
      </div>
      <ul className="divide-y divide-slate-200 border-t border-slate-200">
        {group.steps.map((step) => (
          <StepRow context={context} key={step.key} step={step} />
        ))}
      </ul>
    </section>
  );
}

function StepRow({ context, step }: { context: StepContext; step: CoordinatorStep }) {
  const isNext = step.status === "next";

  return (
    <li
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-4 sm:px-6 ${
        isNext ? "bg-sky-100" : ""
      }`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <StepStatusIcon step={step} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p
              className={`text-sm font-semibold ${
                step.status === "todo" ? "text-slate-700" : "text-slate-950"
              }`}
            >
              {step.label}
            </p>
            {isNext ? <StatusBadge tone="info">Next</StatusBadge> : null}
            {step.status === "automatic" ? (
              <StatusBadge tone="neutral">Automatic</StatusBadge>
            ) : null}
            {step.status === "na" ? (
              <StatusBadge tone="neutral">N/A</StatusBadge>
            ) : null}
            <StepDeadline step={step} />
          </div>
          <p className="mt-0.5 text-sm leading-6 text-slate-600">
            {step.doneBy === "manual" ? markSummary(step) : step.detail}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StepMarkControls context={context} step={step} />
        <StepActionControl context={context} step={step} />
      </div>
    </li>
  );
}

// "Ticked by dana@example.org on Nov 5."
function markSummary(step: CoordinatorStep): string {
  const mark = step.mark;
  if (!mark) return step.detail;
  const when = MARK_DATE_FORMAT.format(new Date(mark.markedAt));
  const what = mark.status === "na" ? "Marked N/A" : "Ticked by hand";
  return `${what}${mark.markedBy ? ` by ${mark.markedBy}` : ""} on ${when}.`;
}

function StepStatusIcon({ step }: { step: CoordinatorStep }) {
  if (step.status === "done") {
    return (
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
        <Icon className="h-3.5 w-3.5">
          <path d="m5 12 5 5 9-10" />
        </Icon>
        <span className="sr-only">Done</span>
      </span>
    );
  }
  if (step.status === "na") {
    return (
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-400 text-white">
        <Icon className="h-3.5 w-3.5">
          <path d="M6 12h12" />
        </Icon>
        <span className="sr-only">Not applicable</span>
      </span>
    );
  }
  if (step.status === "automatic") {
    return (
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-300 text-slate-500">
        <Icon className="h-3 w-3">
          <path d="M13 2 4 14h7l-1 8 9-12h-7z" />
        </Icon>
        <span className="sr-only">Automatic</span>
      </span>
    );
  }
  return (
    <span
      className={`mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 ${
        step.status === "next" ? "border-sky-600" : "border-slate-300"
      }`}
    >
      <span className="sr-only">
        {step.status === "next" ? "Next" : "Not yet"}
      </span>
    </span>
  );
}

// Overdue, or the due date, on a step that is still open.
function StepDeadline({ step }: { step: CoordinatorStep }) {
  if (step.status !== "next" && step.status !== "todo") return null;
  if (step.overdueDays) {
    return (
      <StatusBadge tone="danger">
        Overdue {step.overdueDays} {step.overdueDays === 1 ? "day" : "days"}
      </StatusBadge>
    );
  }
  if (step.due) {
    return <StatusBadge tone="neutral">Due {formatDayLabel(step.due)}</StatusBadge>;
  }
  return null;
}

function reviewHref(eventId: string, review: StepReviewCounts): string {
  const base = `/admin/events/${eventId}`;
  if (review.vendors > 0) return `${base}#vendors`;
  if (review.uploads > 0) return `${base}#uploads`;
  if (review.facilitator > 0) return `${base}#facilitator`;
  if (review.checklist > 0) return `${base}/checklist`;
  return `${base}#vendors`;
}

function actionHref(step: CoordinatorStep, context: StepContext): string | null {
  const base = `/admin/events/${context.eventId}`;
  switch (step.action) {
    case "details":
      return `${base}#event-summary`;
    case "rooms":
      return `${base}#room-bookings`;
    case "facilitator":
      return `${base}#facilitator`;
    case "launch":
      return `${base}?launch=open#launch`;
    case "review":
      return reviewHref(context.eventId, context.review);
    case "contracts":
      return `${base}/contracts`;
    case "checklist":
      return `${base}/checklist`;
    case "schedule":
      return `${base}/schedule`;
    default:
      return null;
  }
}

// The button that takes the coordinator to where the step is done. Only the
// next step's button is prominent.
function StepActionControl({
  context,
  step,
}: {
  context: StepContext;
  step: CoordinatorStep;
}) {
  if (!step.action || !step.actionLabel) return null;
  // Only managers assign the coordinator; a coordinator has nowhere to go.
  if (
    step.key === "coordinator_assigned" &&
    step.status !== "done" &&
    !context.canAssign
  ) {
    return null;
  }
  const variant = step.status === "next" ? "primary" : "secondary";

  if (step.action === "conversations") {
    return (
      <ContactConversationsButton
        contactId={context.contactId}
        contactName={context.contactName}
        eventId={context.eventId}
        label={step.actionLabel}
        labelVariant={variant}
      />
    );
  }

  const href = actionHref(step, context);
  if (!href) return null;
  return (
    <ButtonLink href={href} variant={variant}>
      {step.key === "coordinator_assigned" && step.status !== "done"
        ? "Assign coordinator"
        : step.key === "portal_launched" && step.status === "done"
          ? "Launch preview"
          : step.actionLabel}
    </ButtonLink>
  );
}

// Tick by hand, mark N/A, or take a hand tick back off. A step the portal
// ticked itself has no controls: its data says it happened.
function StepMarkControls({
  context,
  step,
}: {
  context: StepContext;
  step: CoordinatorStep;
}) {
  if (!context.marksAvailable || !step.canMark) return null;

  if (step.doneBy === "manual") {
    return (
      <form action={clearStepAction}>
        <input name="eventId" type="hidden" value={context.eventId} />
        <input name="stepKey" type="hidden" value={step.key} />
        <Button size="sm" type="submit" variant="ghost">
          Undo
        </Button>
      </form>
    );
  }

  if (step.status !== "next" && step.status !== "todo") return null;

  return (
    <form action={markStepAction} className="flex items-center gap-1">
      <input name="eventId" type="hidden" value={context.eventId} />
      <input name="stepKey" type="hidden" value={step.key} />
      {step.canMarkNotApplicable ? (
        <Button name="status" size="sm" type="submit" value="na" variant="ghost">
          N/A
        </Button>
      ) : null}
      <Button name="status" size="sm" type="submit" value="done" variant="ghost">
        Mark done
      </Button>
    </form>
  );
}
