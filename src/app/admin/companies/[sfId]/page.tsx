import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminShell } from "@/components/admin/admin-shell";
import { AdminStatCard } from "@/components/admin/admin-stat-card";
import { FlashBanner } from "@/components/admin/flash-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { StatusBadge, type BadgeTone } from "@/components/ui/status-badge";
import { GhlInquiriesSection } from "@/components/admin/company-ghl-inquiries";
import {
  DomainMatchesSection,
  MergedNamesSection,
  MergeIntoSection,
} from "@/components/admin/company-merge";
import {
  approveContactAction,
  excludeContactAction,
  restoreContactAction,
} from "@/app/admin/system/sf-migration/actions";
import {
  getCompanyDetail,
  type CompanyDirectoryRow,
  type GhlInquiryRow,
  type SfAccountRow,
  type SfContactRow,
  type SfOpportunityRow,
  type SfPandaDocDocumentRow,
} from "@/lib/admin/companies";
import {
  searchMergeTargets,
  type DomainMatch,
  type MergedName,
  type MergeTarget,
} from "@/lib/admin/company-merges";
import { getUserRole, requireAdminUser } from "@/lib/admin/users";
import { pandaDocDocumentUrl } from "@/lib/pandadoc/documents";

// Company detail: the Salesforce-account view their sales team is used to,
// rebuilt on the app's own archive — header stats computed live from the
// opportunity history, contacts, and the full booking timeline — plus the
// GoHighLevel inquiries matched to the company by name. A company known only
// from GoHighLevel inquiries (id "ghl:<name key>") gets a page of just those.
// Dollar amounts are admin-only, matching the Opportunities page.

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

// Their org's Event Sales stages, plus a neutral fallback for anything else.
const stageTones: Record<string, BadgeTone> = {
  Booked: "success",
  "Event Occured": "info",
  "Sent Proposal": "warning",
  "Did Not Book": "neutral",
};

// PandaDoc's status strings as the Salesforce package recorded them. Their
// templates end in a payment step, so "paid" is the fully finished state.
const documentStatusLabels: Record<string, string> = {
  "document.draft": "Draft",
  "document.waiting_approval": "Awaiting approval",
  "document.approved": "Approved",
  "document.rejected": "Approval rejected",
  "document.sent": "Sent",
  "document.viewed": "Viewed",
  "document.waiting_pay": "Signed, awaiting payment",
  "document.completed": "Signed",
  "document.paid": "Signed and paid",
  "document.declined": "Declined",
  "document.voided": "Voided",
};

// Same GHL-migration status flow as /admin/system/sf-migration, keyed off
// sf_contacts.push_status. The actual GHL push ships with that screen; from
// here admins mark this company's contacts approved/excluded in place.
const pushStatusLabels: Record<SfContactRow["push_status"], string> = {
  staged: "Staged",
  approved: "Approved",
  excluded: "Excluded",
  pushed: "Pushed",
  error: "Error",
};

const pushStatusTones: Record<SfContactRow["push_status"], BadgeTone> = {
  staged: "neutral",
  approved: "success",
  excluded: "warning",
  pushed: "info",
  error: "danger",
};

type CompanyDetailPageProps = {
  params: Promise<{ sfId: string }>;
  searchParams: Promise<{ notice?: string; error?: string; mergeSearch?: string }>;
};

export default async function CompanyDetailPage({
  params,
  searchParams,
}: CompanyDetailPageProps) {
  // Managers only (coordinators are sent to the dashboard); isAdmin stays
  // for the value and PandaDoc branches below.
  const { user } = await requireAdminUser();
  const isAdmin = getUserRole(user) === "admin";

  const { sfId: rawId } = await params;
  // Ids are Salesforce ids or "ghl:" plus letters, digits and spaces, so a
  // "%" only ever comes from URL encoding.
  const sfId = rawId.includes("%") ? decodeURIComponent(rawId) : rawId;
  const { notice, error, mergeSearch = "" } = await searchParams;
  const detail = await getCompanyDetail(sfId);
  if (!detail) notFound();
  const returnTo = `/admin/companies/${encodeURIComponent(sfId)}`;

  if (detail.kind === "ghl") {
    const nameKey = detail.stats.name_key ?? "";
    return (
      <GhlCompanyPage
        domainMatches={detail.domainMatches}
        error={error}
        inquiries={detail.ghlInquiries}
        mergedNames={detail.mergedNames}
        mergeResults={
          mergeSearch ? await searchMergeTargets(mergeSearch, nameKey) : []
        }
        mergeSearch={mergeSearch}
        notice={notice}
        returnTo={returnTo}
        stats={detail.stats}
        userEmail={user.email}
      />
    );
  }

  const {
    account,
    stats,
    contacts,
    opportunities,
    documentsByOpportunity,
    portalEventByOpportunity,
    duplicates,
    ghlInquiries,
    mergedNames,
    domainMatches,
  } = detail;

  const wonValue = opportunities
    .filter((opp) => opp.is_won)
    .reduce((sum, opp) => sum + (opp.total_amount ?? opp.amount ?? 0), 0);

  const meta = (
    <span className="flex flex-wrap items-center gap-2">
      <StatusBadge tone="neutral">Salesforce</StatusBadge>
      {account.type ? (
        <StatusBadge tone="neutral">{account.type}</StatusBadge>
      ) : null}
    </span>
  );

  return (
    <AdminShell
      backHref="/admin/companies"
      backLabel="Companies"
      description={<CompanyFacts account={account} />}
      meta={meta}
      title={account.name || "(unnamed company)"}
      userEmail={user.email}
    >
      {notice ? <FlashBanner>{notice}</FlashBanner> : null}

      {error ? <FlashBanner tone="error">{error}</FlashBanner> : null}

      {duplicates.length > 0 ? (
        <section className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
          <p className="font-semibold">
            {duplicates.length} other compan
            {duplicates.length === 1 ? "y" : "ies"} in the archive share this
            name — history below may be split across them:
          </p>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {duplicates.map((dupe) => (
              <li key={dupe.id}>
                <Link
                  className="font-semibold underline underline-offset-4 hover:text-amber-950"
                  href={`/admin/companies/${encodeURIComponent(dupe.id)}`}
                >
                  {dupe.name}
                </Link>{" "}
                ({dupe.won_count.toLocaleString()} booked,{" "}
                {dupe.contact_count.toLocaleString()} contact
                {dupe.contact_count === 1 ? "" : "s"})
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section
        className={`grid gap-4 md:grid-cols-2 ${isAdmin ? "xl:grid-cols-6" : "xl:grid-cols-5"}`}
      >
        <AdminStatCard
          hint={
            ghlInquiries.length > 0
              ? "Won in Salesforce, plus signed in the portal"
              : "Won opportunities, all time"
          }
          label="Events booked"
          value={(stats?.won_count ?? 0).toLocaleString()}
        />
        <AdminStatCard
          hint={`Currently in the Booked stage${stats?.upcoming_booked_count === account.number_of_booked_opportunities ? "" : ` (Salesforce roll-up said ${account.number_of_booked_opportunities ?? 0})`}`}
          label="Upcoming booked"
          value={(stats?.upcoming_booked_count ?? 0).toLocaleString()}
        />
        <AdminStatCard
          hint="Most recent past event across won opportunities"
          label="Last event"
          value={
            stats?.last_event_date ? formatDate(stats.last_event_date) : "—"
          }
        />
        <AdminStatCard
          hint="Soonest upcoming booked event"
          label="Next event"
          value={
            stats?.next_event_date ? formatDate(stats.next_event_date) : "—"
          }
        />
        <AdminStatCard
          hint={
            ghlInquiries.length > 0
              ? "Salesforce contacts plus GoHighLevel inquirers"
              : "Contacts tied to this company"
          }
          label="Contacts"
          value={(stats?.contact_count ?? contacts.length).toLocaleString()}
        />
        {isAdmin ? (
          <AdminStatCard
            hint="Sum of won opportunity amounts"
            label="Won value"
            value={currency.format(wonValue)}
          />
        ) : null}
      </section>

      {ghlInquiries.length > 0 ? (
        <GhlInquiriesSection
          companyName={account.name}
          inquiries={ghlInquiries}
        />
      ) : null}

      <MergedNamesSection mergedNames={mergedNames} returnTo={returnTo} />

      {stats?.name_key ? (
        <DomainMatchesSection
          company={{
            nameKey: stats.name_key,
            name: account.name || "This company",
            source: "salesforce",
          }}
          matches={domainMatches}
          returnTo={returnTo}
        />
      ) : null}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section className="rounded-xl border border-slate-200 bg-white">
          <header className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold text-slate-950">Contacts</h2>
            {isAdmin ? (
              <p className="mt-0.5 text-sm text-slate-600">
                Click a contact&apos;s ⓘ to view its migration status or
                approve it for HighLevel — same flow as Admin → SF Migration.
              </p>
            ) : null}
          </header>
          {contacts.length > 0 ? (
            <ul className="divide-y divide-slate-200">
              {contacts.map((contact) => (
                <ContactRow
                  contact={contact}
                  isAdmin={isAdmin}
                  key={contact.sf_id}
                  returnTo={`/admin/companies/${sfId}`}
                />
              ))}
            </ul>
          ) : (
            <div className="p-5">
              <EmptyState
                description="No staged Salesforce contacts reference this account."
                title="No contacts"
              />
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white">
          <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold text-slate-950">
              Booking history
            </h2>
            <p className="text-sm text-slate-500">
              {opportunities.length.toLocaleString()} opportunit
              {opportunities.length === 1 ? "y" : "ies"} from the Salesforce
              archive
            </p>
          </header>
          {opportunities.length > 0 ? (
            <ul className="divide-y divide-slate-200">
              {opportunities.map((opp) => (
                <OpportunityRow
                  documents={documentsByOpportunity.get(opp.sf_id) ?? []}
                  isAdmin={isAdmin}
                  portalEventId={portalEventByOpportunity.get(opp.sf_id) ?? null}
                  key={opp.sf_id}
                  opp={opp}
                />
              ))}
            </ul>
          ) : (
            <div className="p-5">
              <EmptyState
                description="No opportunities reference this account in the archive."
                title="No booking history"
              />
            </div>
          )}
        </section>
      </div>
    </AdminShell>
  );
}

// A company known only from GoHighLevel inquiries.
function GhlCompanyPage({
  stats,
  inquiries,
  mergedNames,
  domainMatches,
  mergeSearch,
  mergeResults,
  returnTo,
  notice,
  error,
  userEmail,
}: {
  stats: CompanyDirectoryRow;
  inquiries: GhlInquiryRow[];
  mergedNames: MergedName[];
  domainMatches: DomainMatch[];
  mergeSearch: string;
  mergeResults: MergeTarget[];
  returnTo: string;
  notice: string | undefined;
  error: string | undefined;
  userEmail: string | undefined;
}) {
  const company = {
    nameKey: stats.name_key ?? "",
    name: stats.name || "This company",
  };
  return (
    <AdminShell
      backHref="/admin/companies"
      backLabel="Companies"
      description="Known from inquiries sent through GoHighLevel. Not in the Salesforce archive."
      meta={<StatusBadge tone="info">GoHighLevel</StatusBadge>}
      title={stats.name || "(unnamed company)"}
      userEmail={userEmail}
    >
      {notice ? <FlashBanner>{notice}</FlashBanner> : null}

      {error ? <FlashBanner tone="error">{error}</FlashBanner> : null}

      <section className="grid gap-4 md:grid-cols-3 xl:grid-cols-6">
        <AdminStatCard
          hint="Every stage, booked or not"
          label="Inquiries"
          value={stats.ghl_inquiry_count.toLocaleString()}
        />
        <AdminStatCard
          hint="Events with a signed contract"
          label="Events booked"
          value={stats.won_count.toLocaleString()}
        />
        <AdminStatCard
          hint="Booked events still to come"
          label="Upcoming booked"
          value={stats.upcoming_booked_count.toLocaleString()}
        />
        <AdminStatCard
          hint="Most recent past booked event"
          label="Last event"
          value={stats.last_event_date ? formatDate(stats.last_event_date) : "—"}
        />
        <AdminStatCard
          hint="Soonest upcoming booked event"
          label="Next event"
          value={stats.next_event_date ? formatDate(stats.next_event_date) : "—"}
        />
        <AdminStatCard
          hint="People who sent the inquiries"
          label="Contacts"
          value={stats.contact_count.toLocaleString()}
        />
      </section>
      <GhlInquiriesSection companyName={stats.name} inquiries={inquiries} />
      <MergedNamesSection mergedNames={mergedNames} returnTo={returnTo} />
      <DomainMatchesSection
        company={{ ...company, source: "ghl" }}
        matches={domainMatches}
        returnTo={returnTo}
      />
      <MergeIntoSection
        company={company}
        results={mergeResults}
        returnTo={returnTo}
        search={mergeSearch}
      />
    </AdminShell>
  );
}

// Sentence shown in the expanded status panel; wording per Austin
// (2026-08-31), adjusted for statuses where Approve doesn't apply.
function pushStatusDescription(status: SfContactRow["push_status"]): string {
  switch (status) {
    case "pushed":
      return "This contact has already been pushed to HighLevel.";
    case "approved":
      return "This contact is approved and will be included in the next push to HighLevel.";
    case "excluded":
      return "This contact is excluded. Click Approve to push this contact to HighLevel instead.";
    case "error":
      return "This contact hit an error on the last push. Click Approve to retry it.";
    default:
      return "This contact is staged. Click Approve to push this contact to HighLevel.";
  }
}

function ContactRow({
  contact,
  isAdmin,
  returnTo,
}: {
  contact: SfContactRow;
  isAdmin: boolean;
  returnTo: string;
}) {
  const name =
    [contact.first_name, contact.last_name].filter(Boolean).join(" ") ||
    "(no name)";

  const info = (
    <div className="min-w-0">
      <p className="flex flex-wrap items-baseline gap-x-2 font-semibold text-slate-950">
        {name}
        {contact.title ? (
          <span className="text-xs font-medium text-slate-500">
            {contact.title}
          </span>
        ) : null}
      </p>
      <p className="truncate text-sm text-slate-600">
        {[contact.email, contact.phone].filter(Boolean).join(" · ") ||
          "No contact info"}
      </p>
    </div>
  );

  if (!isAdmin) {
    return <li className="px-5 py-3">{info}</li>;
  }

  return (
    <li className="relative px-5 py-3">
      <div className="pr-8">{info}</div>
      <details className="group">
        <summary
          aria-label={`Migration status for ${name}`}
          className="absolute right-4 top-2.5 cursor-pointer list-none rounded-full p-1 text-slate-400 transition group-open:text-slate-950 hover:bg-slate-100 hover:text-slate-950 [&::-webkit-details-marker]:hidden"
          title="Toggle to view status or push to High Level."
        >
          <Icon className="h-4 w-4">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 16v-4" />
            <path d="M12 8h.01" />
          </Icon>
        </summary>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-slate-50 p-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <StatusBadge tone={pushStatusTones[contact.push_status]}>
              {pushStatusLabels[contact.push_status]}
            </StatusBadge>
            <p className="text-sm text-slate-600">
              {pushStatusDescription(contact.push_status)}
            </p>
          </div>
          {contact.push_status !== "pushed" ? (
            <div className="flex items-center gap-2">
              {contact.push_status !== "approved" ? (
                <ContactAction
                  action={approveContactAction}
                  label="Approve"
                  name={name}
                  returnTo={returnTo}
                  sfId={contact.sf_id}
                  tone="primary"
                />
              ) : null}
              {contact.push_status !== "excluded" ? (
                <ContactAction
                  action={excludeContactAction}
                  label="Exclude"
                  name={name}
                  returnTo={returnTo}
                  sfId={contact.sf_id}
                  tone="secondary"
                />
              ) : null}
              {contact.push_status !== "staged" ? (
                <ContactAction
                  action={restoreContactAction}
                  label="Restore"
                  name={name}
                  returnTo={returnTo}
                  sfId={contact.sf_id}
                  tone="secondary"
                />
              ) : null}
            </div>
          ) : null}
        </div>
      </details>
    </li>
  );
}

function ContactAction({
  action,
  label,
  name,
  returnTo,
  sfId,
  tone,
}: {
  action: (formData: FormData) => Promise<void>;
  label: string;
  name: string;
  returnTo: string;
  sfId: string;
  tone: "primary" | "secondary";
}) {
  return (
    <form action={action}>
      <input name="sfId" type="hidden" value={sfId} />
      <input name="name" type="hidden" value={name} />
      <input name="returnTo" type="hidden" value={returnTo} />
      <button
        className={
          tone === "primary"
            ? "rounded-full bg-slate-950 px-3 py-1 text-xs font-semibold text-white transition hover:bg-slate-800"
            : "rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
        }
        type="submit"
      >
        {label}
      </button>
    </form>
  );
}

// One labeled line per known fact, matching how the account header reads in
// Salesforce. Accounts have no email field; website stands in when set.
function CompanyFacts({ account }: { account: SfAccountRow }) {
  const location = [account.billing_city, account.billing_state]
    .filter(Boolean)
    .join(", ");
  const facts = [
    { label: "Salesforce Owner", value: account.owner_name },
    { label: "Phone", value: account.phone },
    { label: "Website", value: account.website },
    { label: "Location", value: location || null },
  ].filter((fact) => fact.value);

  if (facts.length === 0) return null;

  return (
    <>
      {facts.map((fact) => (
        <span className="block" key={fact.label}>
          <span className="font-semibold text-slate-500">{fact.label}: </span>
          {fact.value}
        </span>
      ))}
    </>
  );
}

function OpportunityRow({
  opp,
  documents,
  isAdmin,
  portalEventId,
}: {
  opp: SfOpportunityRow;
  documents: SfPandaDocDocumentRow[];
  isAdmin: boolean;
  portalEventId: string | null;
}) {
  const date = opp.event_date ?? opp.close_date;
  const amount = opp.total_amount ?? opp.amount;

  const facts = [
    opp.head_count ? `${opp.head_count.toLocaleString()} guests` : null,
    isAdmin && amount ? currency.format(amount) : null,
    opp.owner_name,
  ].filter(Boolean);

  return (
    <li className="grid gap-1 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4">
      <div className="min-w-0">
        <p className="truncate font-semibold text-slate-950">
          {opp.name || "(unnamed opportunity)"}
        </p>
        <p className="truncate text-sm text-slate-600">
          {[
            date ? formatDate(date) : "No date",
            ...facts,
          ].join(" · ")}
        </p>
        {portalEventId ? (
          <Link
            className="text-sm font-semibold text-slate-700 underline-offset-2 hover:text-slate-950 hover:underline"
            href={`/admin/events/${portalEventId}/steps`}
          >
            Open in the portal
          </Link>
        ) : null}
      </div>
      <StatusBadge tone={stageTones[opp.stage_name ?? ""] ?? "neutral"}>
        {opp.stage_name || "No stage"}
      </StatusBadge>
      {documents.length > 0 ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm sm:col-span-2">
          {documents.map((doc) => (
            <DocumentLink doc={doc} isAdmin={isAdmin} key={doc.sf_id} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

// One PandaDoc document on an opportunity — contracts, additions, and final
// payments each get their own. Opens in the PandaDoc app (staff login).
function DocumentLink({
  doc,
  isAdmin,
}: {
  doc: SfPandaDocDocumentRow;
  isAdmin: boolean;
}) {
  if (!doc.pandadoc_uuid) return null;

  const dead = ["document.voided", "document.declined"].includes(
    doc.status ?? "",
  );
  const facts = [
    documentStatusLabels[doc.status ?? ""] ?? doc.status,
    isAdmin && doc.total ? currency.format(doc.total) : null,
  ].filter(Boolean);

  return (
    <li className="flex min-w-0 items-baseline gap-1.5">
      <a
        className={`inline-flex min-w-0 items-center gap-1 font-semibold underline underline-offset-4 ${dead ? "text-slate-500 hover:text-slate-700" : "text-slate-900 hover:text-slate-600"}`}
        href={pandaDocDocumentUrl(doc.pandadoc_uuid)}
        rel="noreferrer"
        target="_blank"
        title={doc.name ? `Open "${doc.name}" in PandaDoc` : "Open in PandaDoc"}
      >
        <Icon className="h-3.5 w-3.5 shrink-0">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
        </Icon>
        <span className="truncate">
          {doc.template_name || doc.name || "PandaDoc document"}
        </span>
      </a>
      {facts.length > 0 ? (
        <span className="shrink-0 text-slate-500">{facts.join(" · ")}</span>
      ) : null}
    </li>
  );
}

function formatDate(date: string): string {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(
    new Date(`${date}T00:00:00`),
  );
}
