import Link from "next/link";
import { after } from "next/server";

import { AdminShell } from "@/components/admin/admin-shell";
import { ContractReviewNotesButton } from "@/components/admin/contract-review-notes";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { StatusBadge, type BadgeTone } from "@/components/ui/status-badge";
import {
  contractPaymentLabel,
  CONTRACT_SYNC_MIN_AGE_MS,
  contractStatusLabels,
  listAllContracts,
  syncOpenContracts,
  type AdminContractListItem,
} from "@/lib/admin/contracts";
import {
  resolveStaffCoordinator,
  resolveViewScope,
} from "@/lib/admin/current-coordinator";
import {
  collectCoordinatorNames,
  CONTRACT_STATUS_GROUPS,
  contractStatusGroup,
  contractsVisibleTo,
  contractTab,
  matchesContractFilters,
  ME_COORDINATOR,
  nextContractSort,
  parseContractListFilters,
  parseContractSort,
  sortContracts,
  type ContractListFilters,
  type ContractListTab,
  type ContractSort,
  type ContractSortKey,
} from "@/lib/admin/event-filters";
import { getUserRole } from "@/lib/admin/users";
import {
  explainContractError,
  PANDADOC_TEST_MODE_MESSAGE,
} from "@/lib/contracts/shared";
import { formatEventDates, VENUE_TIME_ZONE } from "@/lib/dates/event-dates";
import { pandaDocDocumentUrl } from "@/lib/pandadoc/documents";
import { requireStaffUser } from "@/lib/admin/session";

// Every PandaDoc contract across every event, for the manager's approval
// pass and for coordinators keeping an eye on their own. Open contracts
// (nothing signed yet) and History (signed, declined, voided) are separate
// tabs; managers see all events, coordinators only their own. Column
// headers sort the tab on screen (?sort=&dir=), e.g. Status to keep each
// status together.

// How long "Refresh statuses" may spend in PandaDoc before showing the page.
const REFRESH_BUDGET_MS = 15_000;
// Background re-reads stop starting new contracts after this long.
const BACKGROUND_BUDGET_MS = 60_000;

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

const statusTone: Record<string, BadgeTone> = {
  draft: "neutral",
  creating: "neutral",
  approval: "warning",
  rejected: "danger",
  sent: "neutral",
  viewed: "warning",
  completed: "success",
  declined: "danger",
  voided: "neutral",
  error: "danger",
};

function shortDate(iso: string | null): string | null {
  if (!iso) return null;
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: VENUE_TIME_ZONE,
    month: "short",
    day: "numeric",
  }).format(value);
}

// One line under the badge saying when the last thing happened.
function statusDetail(contract: AdminContractListItem): string | null {
  switch (contract.status) {
    case "completed": {
      const payment = contractPaymentLabel(contract);
      return [
        contract.completedAt ? `Signed ${shortDate(contract.completedAt)}` : null,
        payment,
      ]
        .filter(Boolean)
        .join(" · ") || null;
    }
    case "viewed":
      return contract.viewedAt ? `Viewed ${shortDate(contract.viewedAt)}` : null;
    case "sent":
      return contract.sentAt ? `Sent ${shortDate(contract.sentAt)}` : null;
    case "approval":
      return "Waiting for a manager in PandaDoc";
    case "rejected":
      return [
        contract.rejectedAt ? `Rejected ${shortDate(contract.rejectedAt)}` : "Rejected",
        contract.rejectedBy ? `by ${contract.rejectedBy}` : null,
      ]
        .filter(Boolean)
        .join(" ");
    case "error":
      if (!contract.lastError) return null;
      // The test-key explanation is a paragraph; the list gets its gist.
      return explainContractError(contract.lastError) === PANDADOC_TEST_MODE_MESSAGE
        ? "PandaDoc test key: can't send to client addresses yet"
        : contract.lastError.slice(0, 80);
    default:
      return null;
  }
}

type AdminContractsPageProps = {
  searchParams: Promise<{
    tab?: string;
    q?: string;
    coordinator?: string;
    status?: string;
    from?: string;
    to?: string;
    sort?: string;
    dir?: string;
    refresh?: string;
  }>;
};

export default async function AdminContractsPage({
  searchParams,
}: AdminContractsPageProps) {
  const staff = await requireStaffUser();
  const { user } = staff;

  const params = await searchParams;
  const isAdmin = getUserRole(user) === "admin";
  const filters = parseContractListFilters(params);
  const sort = parseContractSort(params);
  const refreshing = params.refresh === "1";

  // Statuses come from PandaDoc (and its webhook). "Refresh statuses"
  // re-reads up to 60 open contracts before rendering, four at a time, for
  // at most REFRESH_BUDGET_MS; whatever it didn't reach is re-read in the
  // background. A normal load refreshes the stalest 25 in the background,
  // skipping any re-read in the last few minutes, so quick repeat visits do
  // no PandaDoc work and the next visit is current.
  let refreshLeftover = 0;
  if (refreshing) {
    const outcome = await syncOpenContracts(60, { budgetMs: REFRESH_BUDGET_MS });
    refreshLeftover = outcome.skipped;
    if (refreshLeftover > 0) {
      after(() =>
        syncOpenContracts(refreshLeftover, {
          minAgeMs: CONTRACT_SYNC_MIN_AGE_MS,
          budgetMs: BACKGROUND_BUDGET_MS,
        }),
      );
    }
  } else {
    after(() =>
      syncOpenContracts(25, {
        minAgeMs: CONTRACT_SYNC_MIN_AGE_MS,
        budgetMs: BACKGROUND_BUDGET_MS,
      }),
    );
  }

  const [all, me, scope] = await Promise.all([
    listAllContracts(),
    resolveStaffCoordinator(staff),
    resolveViewScope(staff),
  ]);

  // Scoped to whose work the top bar shows (everyone's, or one
  // coordinator's) before any filter applies; the coordinator dropdown is
  // only offered on everyone's view.
  const scoped = contractsVisibleTo(all, scope);
  const effectiveFilters: ContractListFilters = scope.everyone
    ? filters
    : { ...filters, coordinator: null };

  const defaultOrder = scoped
    .filter((contract) => matchesContractFilters(contract, effectiveFilters, me))
    .sort((a, b) => {
      if (filters.tab === "open") {
        // Approvals first: that's the manager's manual step.
        const aApproval = a.status === "approval" ? 0 : 1;
        const bApproval = b.status === "approval" ? 0 : 1;
        if (aApproval !== bApproval) return aApproval - bApproval;
        return b.updatedAt.localeCompare(a.updatedAt);
      }
      return (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt);
    });
  // A clicked column header sorts on top of that, so ties keep it.
  const rows = sortContracts(defaultOrder, sort);

  const tabCount = (tab: ContractListTab) =>
    scoped.filter((contract) => contractTab(contract.status) === tab).length;
  const approvalCount = scoped.filter((contract) => contract.status === "approval").length;
  const coordinatorNames = collectCoordinatorNames(scoped.map((contract) => contract.event));
  const filtering = Boolean(
    filters.q || effectiveFilters.coordinator || filters.status || filters.from || filters.to,
  );

  const hrefFor = (overrides: Partial<Record<string, string | null>>) => {
    const next = new URLSearchParams();
    const values: Record<string, string | null> = {
      tab: filters.tab === "history" ? "history" : null,
      q: filters.q || null,
      coordinator: effectiveFilters.coordinator,
      status: filters.status,
      from: filters.from,
      to: filters.to,
      sort: sort?.key ?? null,
      dir: sort?.dir === "desc" ? "desc" : null,
      ...overrides,
    };
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
    }
    const qs = next.toString();
    return qs ? `/admin/contracts?${qs}` : "/admin/contracts";
  };

  return (
    <AdminShell
      actions={
        <ButtonLink href={hrefFor({ refresh: "1" })} variant="secondary">
          Refresh statuses
        </ButtonLink>
      }
      description={
        isAdmin
          ? "Every PandaDoc contract across every event. Contracts waiting for approval sit at the top of Open — open one in PandaDoc to approve it."
          : scope.everyone
            ? "PandaDoc contracts on every coordinator's events, with where each one stands. Managers approve contracts."
            : `PandaDoc contracts on ${scope.own ? "your" : scope.whose} events, with where each one stands.`
      }
      title="Contracts"
      userEmail={user.email}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav
          aria-label="Contract tabs"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1"
        >
          {(
            [
              { key: "open", label: "Open" },
              { key: "history", label: "History" },
            ] as const
          ).map((tab) => {
            const active = filters.tab === tab.key;
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={`rounded-md px-3 py-1.5 text-[13px] font-semibold transition ${
                  active
                    ? "bg-slate-100 text-slate-950"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
                }`}
                href={hrefFor({ tab: tab.key === "history" ? "history" : null, status: null })}
                key={tab.key}
              >
                {tab.label}
                <span className={active ? "ml-1.5 opacity-70" : "ml-1.5 text-slate-400"}>
                  {tabCount(tab.key)}
                </span>
              </Link>
            );
          })}
        </nav>
        {filters.tab === "open" && approvalCount > 0 ? (
          <Link
            className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[13px] font-semibold text-amber-900 transition hover:bg-amber-100"
            href={hrefFor({ status: "needs_approval" })}
          >
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            {approvalCount} waiting for approval
          </Link>
        ) : null}
      </div>

      {refreshLeftover > 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
          PandaDoc was slow, so {refreshLeftover}{" "}
          {refreshLeftover === 1 ? "contract is" : "contracts are"} still being
          refreshed in the background. Reload in a minute to see them.
        </p>
      ) : null}

      <form
        action="/admin/contracts"
        className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3"
        method="get"
      >
        {filters.tab === "history" ? <input name="tab" type="hidden" value="history" /> : null}
        {sort ? <input name="sort" type="hidden" value={sort.key} /> : null}
        {sort?.dir === "desc" ? <input name="dir" type="hidden" value="desc" /> : null}
        <label className="grid gap-1 text-xs font-semibold text-slate-500">
          Search
          <input
            className={`${controlClass} w-56`}
            defaultValue={filters.q}
            name="q"
            placeholder="Contract, event, customer…"
            type="search"
          />
        </label>
        {scope.everyone ? (
          <label className="grid gap-1 text-xs font-semibold text-slate-500">
            Coordinator
            <select className={controlClass} defaultValue={filters.coordinator ?? ""} name="coordinator">
              <option value="">Any coordinator</option>
              {me ? <option value={ME_COORDINATOR}>My events</option> : null}
              <option value="unassigned">Unassigned</option>
              {coordinatorNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="grid gap-1 text-xs font-semibold text-slate-500">
          Status
          <select className={controlClass} defaultValue={filters.status ?? ""} name="status">
            <option value="">Any status</option>
            {CONTRACT_STATUS_GROUPS[filters.tab].map((group) => (
              <option key={group.key} value={group.key}>
                {group.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold text-slate-500">
          Event date from
          <input className={controlClass} defaultValue={filters.from ?? ""} name="from" type="date" />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-slate-500">
          Event date to
          <input className={controlClass} defaultValue={filters.to ?? ""} name="to" type="date" />
        </label>
        <button
          className="inline-flex items-center justify-center rounded-lg bg-slate-950 px-4 py-1.5 text-sm font-semibold text-white transition hover:bg-slate-800"
          type="submit"
        >
          Apply
        </button>
        {filtering ? (
          <Link
            className="self-center text-xs font-semibold text-slate-600 underline-offset-2 hover:text-slate-950 hover:underline"
            href={hrefFor({ q: null, coordinator: null, status: null, from: null, to: null })}
          >
            Clear filters
          </Link>
        ) : null}
      </form>

      {!scope.everyone && !scope.me ? (
        <EmptyState
          description={
            scope.own
              ? "Your login has no email address to match against the coordinator on each event, so no contracts can be shown. Ask a manager to check your account, or switch who you're viewing in the top bar."
              : "This coordinator can't be matched to any event's coordinator. Switch who you're viewing in the top bar."
          }
          title="No coordinator match"
        />
      ) : rows.length === 0 ? (
        <EmptyState
          description={
            filtering
              ? "No contracts match these filters."
              : filters.tab === "open"
                ? "Nothing is waiting on a signature or an approval."
                : "No signed, declined, or voided contracts yet."
          }
          title={filters.tab === "open" ? "No open contracts" : "No contract history"}
        />
      ) : (
        <ContractTable
          rows={rows}
          showPandaDocLinks={isAdmin}
          showValues={isAdmin}
          sort={sort}
          sortHref={(key) => {
            const next = nextContractSort(sort, key);
            return hrefFor({
              sort: next?.key ?? null,
              dir: next?.dir === "desc" ? "desc" : null,
            });
          }}
          tab={filters.tab}
        />
      )}
    </AdminShell>
  );
}

const controlClass =
  "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-normal text-slate-800";

function ContractTable({
  rows,
  showPandaDocLinks,
  showValues,
  sort,
  sortHref,
  tab,
}: {
  rows: AdminContractListItem[];
  // PandaDoc is where contracts are approved and coordinators may not
  // approve their own, so the column is managers-only.
  showPandaDocLinks: boolean;
  showValues: boolean;
  sort: ContractSort | null;
  // Where a click on that column's header goes.
  sortHref: (key: ContractSortKey) => string;
  tab: ContractListTab;
}) {
  const header = (key: ContractSortKey, label: string) => (
    <SortHeader active={sort?.key === key ? sort.dir : null} href={sortHref(key)} label={label} />
  );
  const ariaSort = (key: ContractSortKey) =>
    sort?.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined;

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 type-label text-slate-500">
              <th aria-sort={ariaSort("contract")} className="px-5 py-2">
                {header("contract", "Contract")}
              </th>
              <th aria-sort={ariaSort("date")} className="px-4 py-2">
                {header("date", "Event date")}
              </th>
              <th aria-sort={ariaSort("coordinator")} className="px-4 py-2">
                {header("coordinator", "Coordinator")}
              </th>
              <th aria-sort={ariaSort("customer")} className="px-4 py-2">
                {header("customer", "Customer")}
              </th>
              <th aria-sort={ariaSort("status")} className="px-4 py-2">
                {header("status", "Status")}
              </th>
              {showValues ? (
                <th aria-sort={ariaSort("amount")} className="px-4 py-2 text-right">
                  {header("amount", "Amount")}
                </th>
              ) : null}
              {showPandaDocLinks ? (
                <th className="px-5 py-2 text-right">PandaDoc</th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((contract) => {
              const needsApproval = contract.status === "approval";
              const detail = statusDetail(contract);
              const group = contractStatusGroup(contract.status, contract.pandadocStatus);
              return (
                <tr
                  className={`border-b border-slate-100 last:border-b-0 ${
                    needsApproval ? "bg-amber-50/60" : ""
                  }`}
                  key={contract.id}
                >
                  <td className="px-5 py-3 align-top">
                    <p className="font-semibold text-slate-950">{contract.name}</p>
                    <Link
                      className="mt-0.5 block text-xs text-slate-500 underline-offset-2 hover:text-slate-950 hover:underline"
                      href={`/admin/events/${contract.eventId}/contracts`}
                    >
                      {contract.event.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 align-top whitespace-nowrap text-slate-700">
                    {formatEventDates(contract.event.eventDate, contract.event.eventEndDate) || "—"}
                  </td>
                  <td className="px-4 py-3 align-top text-slate-700">
                    {contract.event.coordinatorName || (
                      <span className="text-slate-400">Not assigned</span>
                    )}
                  </td>
                  <td className="px-4 py-3 align-top text-slate-700">
                    {contract.recipientName || "—"}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <span className="inline-flex items-center gap-1.5">
                      <StatusBadge tone={statusTone[contract.status] ?? "neutral"}>
                        {group === "unpaid" ? "Signed, unpaid" : contractStatusLabels[contract.status]}
                      </StatusBadge>
                      {contract.status === "rejected" ? (
                        <ContractReviewNotesButton
                          notes={contract.reviewNotes}
                          rejectedAt={contract.rejectedAt}
                          rejectedBy={contract.rejectedBy}
                        />
                      ) : null}
                    </span>
                    {detail ? (
                      <p className="mt-1 text-xs text-slate-500">{detail}</p>
                    ) : null}
                  </td>
                  {showValues ? (
                    <td className="px-4 py-3 text-right align-top whitespace-nowrap text-slate-700 tabular-nums">
                      {contract.amount !== null ? currency.format(contract.amount) : "—"}
                    </td>
                  ) : null}
                  {showPandaDocLinks ? (
                    <td className="px-5 py-3 text-right align-top whitespace-nowrap">
                      {contract.pandadocDocumentId ? (
                        <a
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                            needsApproval
                              ? "bg-slate-950 text-white hover:bg-slate-800"
                              : "border border-slate-300 text-slate-700 hover:bg-slate-100"
                          }`}
                          href={pandaDocDocumentUrl(contract.pandadocDocumentId)}
                          rel="noreferrer"
                          target="_blank"
                        >
                          {needsApproval ? "Approve in PandaDoc" : tab === "open" ? "Open in PandaDoc" : "View in PandaDoc"}
                          <Icon className="h-3.5 w-3.5">
                            <path d="M7 17 17 7" />
                            <path d="M8 7h9v9" />
                          </Icon>
                        </a>
                      ) : (
                        <span className="text-xs text-slate-400">Not in PandaDoc</span>
                      )}
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// A column header that sorts the table: the arrow shows the direction in
// use, and a faint pair of arrows marks the columns that aren't sorted.
function SortHeader({
  active,
  href,
  label,
}: {
  active: "asc" | "desc" | null;
  href: string;
  label: string;
}) {
  return (
    <Link
      className={`group inline-flex items-center gap-1 transition hover:text-slate-950 ${
        active ? "text-slate-950" : ""
      }`}
      href={href}
      scroll={false}
      title={
        active === null
          ? `Sort by ${label.toLowerCase()}`
          : `Sorted by ${label.toLowerCase()}. Click to change`
      }
    >
      {label}
      <Icon
        className={`h-3 w-3 ${active ? "" : "opacity-40 group-hover:opacity-100"}`}
      >
        {active === "asc" ? (
          <path d="m6 15 6-6 6 6" />
        ) : active === "desc" ? (
          <path d="m6 9 6 6 6-6" />
        ) : (
          <>
            <path d="m8 9 4-4 4 4" />
            <path d="m8 15 4 4 4-4" />
          </>
        )}
      </Icon>
    </Link>
  );
}
