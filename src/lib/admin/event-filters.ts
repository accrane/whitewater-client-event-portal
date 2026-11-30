// Filters shared by the Opportunities pipeline board and the admin
// dashboard: coordinator, group size, event date, and group type. Pure
// functions with no runtime imports so tests can exercise the parsing and
// matching directly. The board applies them client-side because every open
// opportunity is already on the page; the dashboard applies them
// server-side to portal events.
//
// One file rather than two because the test runner imports these .ts
// modules directly and can't resolve an extension-less relative import.

export type OpportunityFilters = {
  // GHL user id of the assigned coordinator, or "unassigned".
  coordinator: string | null;
  // Group size bounds (Number of Guests), inclusive; either may be unset.
  minGuests: number | null;
  maxGuests: number | null;
  // Event date bounds, yyyy-MM-dd, inclusive.
  from: string | null;
  to: string | null;
  // Inquiry Type value as stored in GHL.
  type: string | null;
};

export type FilterableOpportunity = {
  coordinatorId: string | null;
  guestCount: number | null;
  eventDate: string | null;
  inquiryType: string | null;
};

export const UNASSIGNED_COORDINATOR = "unassigned";

export const EMPTY_FILTERS: OpportunityFilters = {
  coordinator: null,
  minGuests: null,
  maxGuests: null,
  from: null,
  to: null,
  type: null,
};

function parseDate(value: string | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

// Whole, non-negative guest counts only; anything else is unset.
export function parseGuestCount(value: string | number | undefined | null): number | null {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
}

// Reads the filter query params; anything malformed is treated as unset so
// a stale or hand-edited URL never breaks the page.
export function parseOpportunityFilters(params: {
  coordinator?: string;
  min_guests?: string;
  max_guests?: string;
  from?: string;
  to?: string;
  type?: string;
}): OpportunityFilters {
  const type = params.type?.trim();
  return {
    coordinator: params.coordinator?.trim() || null,
    minGuests: parseGuestCount(params.min_guests),
    maxGuests: parseGuestCount(params.max_guests),
    from: parseDate(params.from),
    to: parseDate(params.to),
    type: type || null,
  };
}

export function hasActiveFilters(filters: OpportunityFilters): boolean {
  return countActiveFilters(filters) > 0;
}

export function countActiveFilters(filters: OpportunityFilters): number {
  return [
    filters.coordinator,
    filters.minGuests !== null || filters.maxGuests !== null,
    filters.from || filters.to,
    filters.type,
  ].filter(Boolean).length;
}

// Writes the active filters onto a URLSearchParams (skipping unset ones) so
// stage links and the URL bar carry them.
export function applyFiltersToParams(
  params: URLSearchParams,
  filters: OpportunityFilters,
): void {
  if (filters.coordinator) params.set("coordinator", filters.coordinator);
  // typeof guards (not `!== null`) so a stale client state object from a
  // hot reload can never write "undefined" into the URL.
  if (typeof filters.minGuests === "number") params.set("min_guests", String(filters.minGuests));
  if (typeof filters.maxGuests === "number") params.set("max_guests", String(filters.maxGuests));
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.type) params.set("type", filters.type);
}

export function matchesOpportunityFilters(
  opportunity: FilterableOpportunity,
  filters: OpportunityFilters,
): boolean {
  if (filters.coordinator) {
    if (filters.coordinator === UNASSIGNED_COORDINATOR) {
      if (opportunity.coordinatorId) return false;
    } else if (opportunity.coordinatorId !== filters.coordinator) {
      return false;
    }
  }

  if (filters.minGuests !== null || filters.maxGuests !== null) {
    // A card with no guest count can't match a size filter.
    if (opportunity.guestCount === null) return false;
    if (filters.minGuests !== null && opportunity.guestCount < filters.minGuests) return false;
    if (filters.maxGuests !== null && opportunity.guestCount > filters.maxGuests) return false;
  }

  if (filters.from || filters.to) {
    // Same rule as the Won tab: no recorded event date, no date match.
    if (!opportunity.eventDate) return false;
    if (filters.from && opportunity.eventDate < filters.from) return false;
    if (filters.to && opportunity.eventDate > filters.to) return false;
  }

  if (filters.type) {
    if ((opportunity.inquiryType ?? "").toLowerCase() !== filters.type.toLowerCase()) {
      return false;
    }
  }

  return true;
}

// Distinct Inquiry Type values across the pipeline, alphabetical, so the
// dropdown offers exactly what GHL holds rather than a hard-coded list.
export function collectGroupTypes(
  opportunities: { inquiryType: string | null }[],
): string[] {
  const seen = new Map<string, string>();
  for (const opportunity of opportunities) {
    const value = opportunity.inquiryType?.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (!seen.has(key)) seen.set(key, value);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

// ---- Dashboard ------------------------------------------------------------
//
// The same filters applied to portal events, plus a switch that widens the
// contracts "Needs attention" list from the three-week deadline window to
// every upcoming launched event.

export type DashboardFilters = OpportunityFilters & {
  // "window" = the deadline rules (three weeks out, two weeks for payment);
  // "all" = every upcoming launched event the rules would ever flag.
  contracts: "window" | "all";
};

// Coordinator option meaning "the signed-in user's events".
export const ME_COORDINATOR = "me";

export type FilterableEvent = {
  coordinatorName: string | null;
  coordinatorEmail: string | null;
  coordinatorGhlUserId: string | null;
  numberOfGuests: number | null;
  eventDate: string | null;
  eventType: string | null;
};

// Who the signed-in user is as a coordinator: their login email plus, when
// a GHL user shares that email, that user's id and name. Events carry the
// coordinator in a snapshot written at assignment time, so any of the three
// may be the only thing that still matches.
export type CurrentCoordinator = {
  email: string | null;
  ghlUserId: string | null;
  name: string | null;
};

export function parseDashboardFilters(params: {
  coordinator?: string;
  min_guests?: string;
  max_guests?: string;
  from?: string;
  to?: string;
  type?: string;
  contracts?: string;
}): DashboardFilters {
  return {
    ...parseOpportunityFilters(params),
    contracts: params.contracts === "all" ? "all" : "window",
  };
}

function sameText(a: string | null | undefined, b: string | null | undefined): boolean {
  return Boolean(a && b) && a!.trim().toLowerCase() === b!.trim().toLowerCase();
}

export function isCurrentCoordinatorsEvent(
  event: FilterableEvent,
  me: CurrentCoordinator,
): boolean {
  return (
    sameText(event.coordinatorEmail, me.email) ||
    (Boolean(me.ghlUserId) && event.coordinatorGhlUserId === me.ghlUserId) ||
    sameText(event.coordinatorName, me.name)
  );
}

// The same rule as isCurrentCoordinatorsEvent, as a PostgREST or() filter
// over the events table's ghl_snapshot, for lists that page in the
// database (the Events page). Values go inside or() syntax, where commas,
// parentheses, quotes and the wildcards are special, so those characters
// are dropped; ilike without wildcards is a case-insensitive equality.
// Never returns a filter that matches everything: a coordinator with no
// usable identity gets one that matches nothing.
export function coordinatorScopeFilter(me: CurrentCoordinator): string {
  const clean = (value: string | null | undefined) =>
    value?.replace(/[,()*%\\"]/g, " ").replace(/\s+/g, " ").trim() || null;
  const clauses: string[] = [];
  const email = clean(me.email);
  if (email) clauses.push(`ghl_snapshot->planner->>email.ilike.${email}`);
  const ghlUserId = clean(me.ghlUserId);
  if (ghlUserId) clauses.push(`ghl_snapshot->planner->>id.eq.${ghlUserId}`);
  const name = clean(me.name);
  if (name) clauses.push(`ghl_snapshot->planner->>name.ilike.${name}`);
  return clauses.length > 0
    ? clauses.join(",")
    : "id.eq.00000000-0000-0000-0000-000000000000";
}

// Coordinator values on the dashboard are names (what events store
// reliably), "unassigned", or "me". Everything else defers to the shared
// opportunity matcher.
export function matchesDashboardEvent(
  event: FilterableEvent,
  filters: OpportunityFilters,
  me: CurrentCoordinator | null,
): boolean {
  if (filters.coordinator === ME_COORDINATOR) {
    if (!me || !isCurrentCoordinatorsEvent(event, me)) return false;
  } else if (filters.coordinator === UNASSIGNED_COORDINATOR) {
    if (event.coordinatorName?.trim()) return false;
  } else if (filters.coordinator) {
    if (!sameText(event.coordinatorName, filters.coordinator)) return false;
  }

  return matchesOpportunityFilters(
    {
      coordinatorId: null,
      guestCount: event.numberOfGuests,
      eventDate: event.eventDate,
      inquiryType: event.eventType,
    },
    { ...filters, coordinator: null },
  );
}

// Distinct coordinator names across the events, alphabetical, for the
// dropdown. Case-insensitive so "sam" and "Sam" don't appear twice.
export function collectCoordinatorNames(
  events: { coordinatorName: string | null }[],
): string[] {
  const seen = new Map<string, string>();
  for (const event of events) {
    const name = event.coordinatorName?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (!seen.has(key)) seen.set(key, name);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

// ---- Contracts page ---------------------------------------------------------
//
// Filters for the all-contracts list (/admin/contracts): tab, free-text
// search, coordinator, status group, and event-date bounds. Coordinators
// only ever see their own events' contracts; managers see everything.

export type ContractListTab = "open" | "history";

// Status groups as the page offers them; each maps to contract statuses.
export type ContractStatusGroup =
  | "needs_approval"
  | "rejected"
  | "awaiting_signature"
  | "viewed"
  | "failed"
  | "signed"
  | "unpaid"
  | "declined"
  | "voided";

export const CONTRACT_STATUS_GROUPS: Record<
  ContractListTab,
  { key: ContractStatusGroup; label: string }[]
> = {
  open: [
    { key: "needs_approval", label: "Needs approval" },
    { key: "rejected", label: "Rejected by manager" },
    { key: "awaiting_signature", label: "Awaiting signature" },
    { key: "viewed", label: "Viewed by customer" },
    { key: "failed", label: "Failed / draft" },
  ],
  history: [
    { key: "signed", label: "Signed" },
    { key: "unpaid", label: "Signed, unpaid" },
    { key: "declined", label: "Declined" },
    { key: "voided", label: "Voided" },
  ],
};

export type ContractListFilters = {
  tab: ContractListTab;
  q: string;
  // Coordinator name, "me", or null for everyone.
  coordinator: string | null;
  status: ContractStatusGroup | null;
  from: string | null;
  to: string | null;
};

export type FilterableContract = {
  name: string;
  status: string;
  pandadocStatus: string | null;
  recipientName: string | null;
  event: FilterableEvent & { name: string };
};

// Statuses that count as still open (not signed, declined, or voided).
export const OPEN_STATUSES = ["draft", "creating", "approval", "rejected", "sent", "viewed", "error"];

export function contractTab(status: string): ContractListTab {
  return OPEN_STATUSES.includes(status) ? "open" : "history";
}

export function parseContractListFilters(params: {
  tab?: string;
  q?: string;
  coordinator?: string;
  status?: string;
  from?: string;
  to?: string;
}): ContractListFilters {
  const tab: ContractListTab = params.tab === "history" ? "history" : "open";
  const status = params.status?.trim() as ContractStatusGroup | undefined;
  return {
    tab,
    q: params.q?.trim() ?? "",
    coordinator: params.coordinator?.trim() || null,
    status:
      status && CONTRACT_STATUS_GROUPS[tab].some((group) => group.key === status)
        ? status
        : null,
    from: parseDate(params.from),
    to: parseDate(params.to),
  };
}

export function contractStatusGroup(
  status: string,
  pandadocStatus: string | null,
): ContractStatusGroup | null {
  switch (status) {
    case "approval":
      return "needs_approval";
    case "rejected":
      return "rejected";
    case "sent":
      return "awaiting_signature";
    case "viewed":
      return "viewed";
    case "draft":
    case "creating":
    case "error":
      return "failed";
    case "completed":
      return pandadocStatus === "document.waiting_pay" ? "unpaid" : "signed";
    case "declined":
      return "declined";
    case "voided":
      return "voided";
    default:
      return null;
  }
}

export function matchesContractFilters(
  contract: FilterableContract,
  filters: ContractListFilters,
  me: CurrentCoordinator | null,
): boolean {
  if (contractTab(contract.status) !== filters.tab) return false;

  if (filters.status) {
    const group = contractStatusGroup(contract.status, contract.pandadocStatus);
    // "Signed" also covers signed-but-unpaid; "unpaid" is the narrower view.
    const matches =
      group === filters.status || (filters.status === "signed" && group === "unpaid");
    if (!matches) return false;
  }

  if (filters.q) {
    const term = filters.q.toLowerCase();
    const haystack = [
      contract.name,
      contract.event.name,
      contract.recipientName,
      contract.event.coordinatorName,
    ]
      .filter((value): value is string => Boolean(value))
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(term)) return false;
  }

  return matchesDashboardEvent(
    contract.event,
    {
      ...EMPTY_FILTERS,
      coordinator: filters.coordinator,
      from: filters.from,
      to: filters.to,
    },
    me,
  );
}

// Whose work a page lists (resolveViewScope): everyone's, or one
// coordinator's. Managers default to everyone and coordinators to
// themselves; either can switch from the top bar. A scoped view whose
// coordinator can't be matched lists nothing.
export type ViewScope = { everyone: boolean; me: CurrentCoordinator | null };

// Whose contracts a page lists, before any filter: every event's, or only
// the scoped coordinator's events'.
export function contractsVisibleTo<T extends { event: FilterableEvent }>(
  contracts: T[],
  viewer: ViewScope,
): T[] {
  if (viewer.everyone) return contracts;
  const me = viewer.me;
  if (!me) return [];
  return contracts.filter((contract) => isCurrentCoordinatorsEvent(contract.event, me));
}

// Which GHL opportunities the Opportunities page lists: all of them, or only
// those assigned to the scoped coordinator's GHL user.
// The portal keeps the opportunity's assignee and the contact's owner in
// step (assignOpportunityCoordinator), so "my contacts' opportunities" is
// the assignee. A coordinator with no GHL user sees none — the search
// result carries no email or name to fall back on.
export function opportunitiesVisibleTo<T extends { assignedTo: string | null }>(
  opportunities: T[],
  viewer: ViewScope,
): T[] {
  if (viewer.everyone) return opportunities;
  const ghlUserId = viewer.me?.ghlUserId;
  if (!ghlUserId) return [];
  return opportunities.filter((opportunity) => opportunity.assignedTo === ghlUserId);
}

// Which room reservations the Events Calendar lists: all of them, or only
// reservations carrying the scoped coordinator's name (reservations store the coordinator as text, the name picked when
// the rooms were reserved — the same name the calendar groups and colors
// by). A coordinator with no GHL match has no name to match and sees none.
export function assignmentsVisibleTo<
  T extends { coordinator_name: string | null },
>(assignments: T[], viewer: ViewScope): T[] {
  if (viewer.everyone) return assignments;
  const name = viewer.me?.name?.trim().toLowerCase();
  if (!name) return [];
  return assignments.filter(
    (assignment) => assignment.coordinator_name?.trim().toLowerCase() === name,
  );
}

// Column sorting for the contracts table, chosen by clicking a header and
// kept in the page address (?sort=&dir=). No sort means the page's own
// order (approvals first on Open, newest first on History).

export type ContractSortKey =
  | "contract"
  | "date"
  | "coordinator"
  | "customer"
  | "status"
  | "amount";

export type ContractSort = { key: ContractSortKey; dir: "asc" | "desc" };

const CONTRACT_SORT_KEYS: ContractSortKey[] = [
  "contract",
  "date",
  "coordinator",
  "customer",
  "status",
  "amount",
];

export function parseContractSort(params: {
  sort?: string;
  dir?: string;
}): ContractSort | null {
  const key = CONTRACT_SORT_KEYS.find((candidate) => candidate === params.sort);
  if (!key) return null;
  return { key, dir: params.dir === "desc" ? "desc" : "asc" };
}

// What a header click leads to: its first direction (largest amount first,
// everything else A→Z / soonest first), then the reverse, then back to the
// page's own order. Null means "drop the sort".
export function nextContractSort(
  current: ContractSort | null,
  key: ContractSortKey,
): ContractSort | null {
  const first = key === "amount" ? "desc" : "asc";
  if (current?.key !== key) return { key, dir: first };
  if (current.dir === first) return { key, dir: first === "asc" ? "desc" : "asc" };
  return null;
}

// Sorting by status keeps each status group together, in the order a
// contract moves through them.
const STATUS_GROUP_ORDER: ContractStatusGroup[] = [
  "needs_approval",
  "rejected",
  "failed",
  "awaiting_signature",
  "viewed",
  "signed",
  "unpaid",
  "declined",
  "voided",
];

export type SortableContract = {
  name: string;
  status: string;
  pandadocStatus: string | null;
  recipientName: string | null;
  amount: number | null;
  event: { eventDate: string | null; coordinatorName: string | null };
};

function contractSortValue(
  contract: SortableContract,
  key: ContractSortKey,
): string | number | null {
  switch (key) {
    case "contract":
      return contract.name.trim().toLowerCase() || null;
    case "date":
      return contract.event.eventDate;
    case "coordinator":
      return contract.event.coordinatorName?.trim().toLowerCase() || null;
    case "customer":
      return contract.recipientName?.trim().toLowerCase() || null;
    case "status": {
      const group = contractStatusGroup(contract.status, contract.pandadocStatus);
      const rank = group ? STATUS_GROUP_ORDER.indexOf(group) : -1;
      return rank === -1 ? null : rank;
    }
    case "amount":
      return contract.amount;
  }
}

// Returns a new array. Rows that tie keep the order they came in, and rows
// with nothing in the sorted column go last in either direction.
export function sortContracts<T extends SortableContract>(
  rows: T[],
  sort: ContractSort | null,
): T[] {
  if (!sort) return rows;
  const flip = sort.dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const left = contractSortValue(a, sort.key);
    const right = contractSortValue(b, sort.key);
    if (left === null || right === null) {
      return left === right ? 0 : left === null ? 1 : -1;
    }
    if (typeof left === "number" && typeof right === "number") {
      return (left - right) * flip;
    }
    return String(left).localeCompare(String(right)) * flip;
  });
}
