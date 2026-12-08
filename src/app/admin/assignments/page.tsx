import { addMonths, format, isSameMonth, subMonths } from "date-fns";
import Link from "next/link";

import { AdminShell } from "@/components/admin/admin-shell";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  listUpcomingAssignments,
  type UpcomingAssignment,
} from "@/lib/admin/room-calendar";
import { calendarDatesByDay } from "@/lib/admin/calendar-date-rules";
import { listCalendarDates } from "@/lib/admin/calendar-dates";
import { pickCoordinatorColor } from "@/lib/admin/coordinator-color-rules";
import { getCoordinatorColors } from "@/lib/admin/coordinator-colors";
import {
  resolveViewScope,
  type StaffViewScope,
} from "@/lib/admin/current-coordinator";
import { assignmentsVisibleTo } from "@/lib/admin/event-filters";
import { listGhlCoordinatorUsers, listGhlUsers } from "@/lib/ghl/location-data";
import { requireStaffUser } from "@/lib/admin/session";
import {
  addDays,
  formatDayLabelWithYear,
  formatVenueTime,
  venueDay,
} from "@/lib/dates/event-dates";

// Events Calendar (the route keeps its original /admin/assignments address):
// every coordinator's reservations, or one coordinator's, by the top bar's
// choice (resolveViewScope, assignmentsVisibleTo).
type AssignmentViewer = StaffViewScope;

import {
  AddCalendarDateButton,
  CalendarDateList,
} from "./calendar-dates";
import {
  monthGridRange,
  parseMonthParam,
  CoordinatorMonthCalendar,
  UNASSIGNED_COLOR,
  venueToday,
} from "./coordinator-calendar";

const UNASSIGNED = "Unassigned";

// Accept only YYYY-MM-DD values from the query string; anything else is
// treated as unset.
function parseDateParam(value: string | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function groupByCoordinator(
  coordinatorNames: string[],
  assignments: UpcomingAssignment[],
) {
  const groups = new Map<string, UpcomingAssignment[]>(
    coordinatorNames.map((name) => [name, []]),
  );

  for (const assignment of assignments) {
    // Keep a column for names that were removed from settings but still
    // have assigned reservations.
    const name = assignment.coordinator_name?.trim() || UNASSIGNED;
    const bucket = groups.get(name);
    if (bucket) {
      bucket.push(assignment);
    } else {
      groups.set(name, [assignment]);
    }
  }

  // Only show the Unassigned column when something is actually unassigned.
  const unassigned = groups.get(UNASSIGNED);
  if (unassigned && unassigned.length === 0) {
    groups.delete(UNASSIGNED);
  }

  return groups;
}

// Heroicons "hand-raised" (outline) — signals "hold on" for held rooms.
function HandRaisedIcon() {
  return (
    <svg
      aria-label="Held"
      className="h-4 w-4"
      fill="none"
      role="img"
      stroke="currentColor"
      strokeWidth={1.5}
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M10.05 4.575C10.05 3.70515 9.34486 3 8.47501 3C7.60516 3 6.90001 3.70515 6.90001 4.575L6.9 7.575M10.05 4.575L10.05 3.075C10.05 2.20515 10.7552 1.5 11.625 1.5C12.4949 1.5 13.2 2.20515 13.2 3.075L13.2 4.575M10.05 4.575L10.125 10.5M13.2 11.25V4.575M13.2 4.575C13.2 3.70515 13.9052 3 14.775 3C15.6449 3 16.35 3.70515 16.35 4.575V15M6.9 7.575C6.9 6.70515 6.19485 6 5.325 6C4.45515 6 3.75 6.70515 3.75 7.575V15.75C3.75 19.4779 6.77208 22.5 10.5 22.5H12.5179C13.9103 22.5 15.2456 21.9469 16.2302 20.9623L17.9623 19.2302C18.9469 18.2456 19.5 16.9103 19.5 15.5179L19.5031 13.494C19.5046 13.3209 19.5701 13.1533 19.7007 13.0227C20.3158 12.4076 20.3158 11.4104 19.7007 10.7953C19.0857 10.1802 18.0884 10.1802 17.4733 10.7953C16.7315 11.5371 16.3578 12.5111 16.3531 13.4815M6.9 7.575V12M13.17 16.318C13.5599 15.9281 14.0035 15.6248 14.477 15.4079C15.0701 15.1362 15.71 15.0003 16.35 15M16.3519 15H16.35"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-label="Booked"
      className="h-4 w-4"
      fill="none"
      role="img"
      stroke="currentColor"
      strokeWidth={2.5}
      viewBox="0 0 24 24"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
    </svg>
  );
}

function AssignmentCard({ assignment }: { assignment: UpcomingAssignment }) {
  const isHeld = assignment.status === "held";
  const roomColor = assignment.rooms?.color ?? "#64748b";
  return (
    <div
      className="relative rounded-xl px-3 py-2.5"
      style={{
        backgroundColor: roomColor,
        opacity: isHeld ? 0.45 : 1,
        borderWidth: "2px",
        borderStyle: isHeld ? "dashed" : "solid",
        borderColor: isHeld ? roomColor : "transparent",
      }}
      title={`${assignment.title} (${assignment.status})`}
    >
      <span className="absolute right-2 top-2 text-white">
        {isHeld ? <HandRaisedIcon /> : <CheckIcon />}
      </span>
      <p
        className="pr-6 text-sm font-semibold text-white truncate"
        style={{ textShadow: "0 1px 2px rgba(0,0,0,0.2)" }}
      >
        {assignment.title}
      </p>
      <p className="mt-0.5 text-xs text-white/90">
        {formatDayLabelWithYear(venueDay(assignment.start_datetime))} ·{" "}
        {formatVenueTime(assignment.start_datetime)}
      </p>
      <p className="text-xs font-medium text-white/80">
        {assignment.rooms?.name ?? "No room"}
      </p>
    </div>
  );
}

function coordinatorNameOf(assignment: UpcomingAssignment): string {
  return assignment.coordinator_name?.trim() || UNASSIGNED;
}

type AdminAssignmentsPageProps = {
  searchParams: Promise<{
    view?: string;
    month?: string;
    coordinators?: string;
    from?: string;
    to?: string;
  }>;
};

export default async function AdminAssignmentsPage({
  searchParams,
}: AdminAssignmentsPageProps) {
  const staff = await requireStaffUser();
  const { user } = staff;
  const viewer: AssignmentViewer = await resolveViewScope(staff);
  const everyone = viewer.everyone;
  const coordinatorWithoutMatch = !everyone && !viewer.me?.name;

  const params = await searchParams;
  const view = params.view === "columns" ? "columns" : "calendar";

  return (
    <AdminShell
      description={
        everyone
          ? view === "calendar"
            ? "Every coordinator's assigned events on one month calendar, colored by coordinator. Faded chips are held rooms; solid chips are confirmed bookings."
            : "Every coordinator with their upcoming assigned events, side by side, so it's easy to spot anyone carrying too many at once. Faded cards are held rooms; solid cards are confirmed bookings."
          : view === "calendar"
            ? `${viewer.whose} assigned events on a month calendar. Faded chips are held rooms; solid chips are confirmed bookings.`
            : `${viewer.whose} upcoming assigned events in one column. Faded cards are held rooms; solid cards are confirmed bookings.`
      }
      title="Events Calendar"
      userEmail={user.email}
    >
      {coordinatorWithoutMatch ? (
        <EmptyState
          description={
            viewer.own
              ? "Your login doesn't match a GoHighLevel user, so your events can't be picked out. Ask a manager to check that your GHL staff user has the same email address as your portal login, or switch who you're viewing in the top bar."
              : "This coordinator's login doesn't match a GoHighLevel user, so their events can't be picked out. Switch who you're viewing in the top bar."
          }
          title="No coordinator match"
        />
      ) : view === "calendar" ? (
        <CalendarView
          coordinatorsParam={params.coordinators}
          monthParam={params.month}
          viewer={viewer}
        />
      ) : (
        <ColumnsView
          from={parseDateParam(params.from)}
          to={parseDateParam(params.to)}
          viewer={viewer}
        />
      )}
    </AdminShell>
  );
}

// Calendar | Columns switch, shared by both views. Each side keeps its own
// query state (month/coordinators vs from/to) so switching back restores it.
function ViewToggle({ view }: { view: "calendar" | "columns" }) {
  return (
    <div
      aria-label="Layout"
      className="flex gap-1 rounded-lg bg-slate-100 p-1"
      role="group"
    >
      {[
        { key: "calendar", label: "Calendar", href: "/admin/assignments" },
        { key: "columns", label: "Columns", href: "/admin/assignments?view=columns" },
      ].map((option) => (
        <Link
          aria-current={view === option.key ? "page" : undefined}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
            view === option.key
              ? "bg-white text-slate-950 shadow-sm"
              : "text-slate-600 hover:text-slate-950"
          }`}
          href={option.href}
          key={option.key}
        >
          {option.label}
        </Link>
      ))}
    </div>
  );
}

// Month grid of every coordinator's assignments. The month and the coordinator
// filter live in the URL (?month=YYYY-MM&coordinators=Name,Name) so the arrows
// and chips are plain links and a view can be bookmarked or shared.
async function CalendarView({
  monthParam,
  coordinatorsParam,
  viewer,
}: {
  monthParam: string | undefined;
  coordinatorsParam: string | undefined;
  viewer: AssignmentViewer;
}) {
  const month = parseMonthParam(monthParam);
  const { start, end } = monthGridRange(month);

  // Every GHL user, not just coordinators, so an admin-role user who holds
  // events still finds their stored color by name.
  const gridFrom = format(start, "yyyy-MM-dd");
  const gridTo = format(end, "yyyy-MM-dd");
  // Festival/blackout dates show for everyone, whoever's calendar this is.
  const [allGhlUsers, allAssignments, calendarDates] = await Promise.all([
    listGhlUsers(),
    listUpcomingAssignments({ from: gridFrom, to: gridTo }),
    listCalendarDates({ from: gridFrom, to: gridTo }),
  ]);
  const assignments = assignmentsVisibleTo(allAssignments, viewer);

  // Coordinator order: GHL staff coordinators first, then anyone else who still
  // has assignments this month, then Unassigned. Colors are each
  // coordinator's stored color, the same one their Opportunities cards
  // carry; a name GHL doesn't know gets a spare color for this page. A
  // coordinator's own calendar lists just them.
  const ghlUsers = allGhlUsers.filter((user) => user.role === "user");
  const coordinatorNames = viewer.everyone
    ? [...ghlUsers.map((u) => u.name)]
    : [viewer.me?.name ?? UNASSIGNED];
  for (const assignment of assignments) {
    const name = coordinatorNameOf(assignment);
    if (name !== UNASSIGNED && !coordinatorNames.includes(name)) {
      coordinatorNames.push(name);
    }
  }
  const idByName = new Map(allGhlUsers.map((user) => [user.name, user.id]));
  const storedColors = await getCoordinatorColors(
    coordinatorNames
      .map((name) => idByName.get(name))
      .filter((id): id is string => Boolean(id)),
  );
  const colorByCoordinator = new Map<string, string>();
  for (const name of coordinatorNames) {
    const id = idByName.get(name);
    colorByCoordinator.set(
      name,
      (id && storedColors.get(id)) ||
        pickCoordinatorColor([...storedColors.values(), ...colorByCoordinator.values()]),
    );
  }
  colorByCoordinator.set(UNASSIGNED, UNASSIGNED_COLOR);

  const countByCoordinator = new Map<string, number>();
  for (const assignment of assignments) {
    const name = coordinatorNameOf(assignment);
    countByCoordinator.set(name, (countByCoordinator.get(name) ?? 0) + 1);
  }
  const hasUnassigned = (countByCoordinator.get(UNASSIGNED) ?? 0) > 0;
  const chipNames = hasUnassigned ? [...coordinatorNames, UNASSIGNED] : coordinatorNames;

  // Selected coordinators come from the URL; unknown names are ignored, and an
  // empty selection means everyone.
  const selected = new Set(
    (coordinatorsParam ?? "")
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name && chipNames.includes(name)),
  );
  const visible =
    selected.size === 0
      ? assignments
      : assignments.filter((assignment) =>
          selected.has(coordinatorNameOf(assignment)),
        );

  const hrefFor = (nextMonth: Date, nextSelected: Set<string>) => {
    const query = new URLSearchParams();
    if (!isSameMonth(nextMonth, venueToday())) {
      query.set("month", format(nextMonth, "yyyy-MM"));
    }
    if (nextSelected.size > 0) {
      query.set("coordinators", [...nextSelected].join(","));
    }
    const qs = query.toString();
    return qs ? `/admin/assignments?${qs}` : "/admin/assignments";
  };
  const toggled = (name: string) => {
    const next = new Set(selected);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    return next;
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link
            aria-label="Previous month"
            className={buttonClasses("secondary", "sm")}
            href={hrefFor(subMonths(month, 1), selected)}
          >
            <ChevronIcon direction="left" />
          </Link>
          <Link
            aria-label="Next month"
            className={buttonClasses("secondary", "sm")}
            href={hrefFor(addMonths(month, 1), selected)}
          >
            <ChevronIcon direction="right" />
          </Link>
          <h2 className="ml-1 text-base font-semibold text-slate-950">
            {format(month, "MMMM yyyy")}
          </h2>
          {!isSameMonth(month, venueToday()) ? (
            <Link
              className="text-xs font-semibold text-slate-500 underline-offset-2 hover:text-slate-950 hover:underline"
              href={hrefFor(venueToday(), selected)}
            >
              Today
            </Link>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <AddCalendarDateButton available={calendarDates.available} />
          <ViewToggle view="calendar" />
        </div>
      </div>

      {chipNames.length === 0 ? (
        <EmptyState
          description="Coordinators come from your GoHighLevel users. Once GHL is configured and reservations are assigned a coordinator, their events appear here."
          title="No coordinators yet"
        />
      ) : !viewer.everyone ? (
        // One coordinator: no legend to filter by, just the month's count.
        <p className="text-xs text-slate-500">
          {assignments.length === 0
            ? `No assigned events in ${format(month, "MMMM")}.`
            : `${assignments.length} event${assignments.length === 1 ? "" : "s"} in ${format(month, "MMMM")}.`}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Link
            aria-current={selected.size === 0 ? "true" : undefined}
            className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition ${
              selected.size === 0
                ? "border-slate-950 bg-slate-950 text-white"
                : "border-slate-300 bg-white text-slate-600 hover:border-slate-400"
            }`}
            href={hrefFor(month, new Set())}
          >
            All coordinators
          </Link>
          {chipNames.map((name) => {
            const active = selected.size === 0 || selected.has(name);
            const count = countByCoordinator.get(name) ?? 0;
            return (
              <Link
                aria-pressed={selected.has(name)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition ${
                  active
                    ? "border-slate-300 bg-white text-slate-800 hover:border-slate-400"
                    : "border-slate-200 bg-slate-50 text-slate-400 hover:text-slate-600"
                }`}
                href={hrefFor(month, toggled(name))}
                key={name}
                title={
                  selected.has(name)
                    ? `Hide ${name}`
                    : `Show only ${name}${selected.size > 0 ? " too" : ""}`
                }
              >
                <span
                  aria-hidden
                  className="h-2.5 w-2.5 rounded-full"
                  style={{
                    backgroundColor: colorByCoordinator.get(name),
                    opacity: active ? 1 : 0.4,
                  }}
                />
                {name}
                <span
                  className={`rounded-sm px-1 text-[11px] ${
                    count > 0 && active
                      ? "bg-slate-100 text-[var(--brand)]"
                      : "bg-slate-100 text-slate-400"
                  }`}
                >
                  {count}
                </span>
              </Link>
            );
          })}
          <p className="w-full text-xs text-slate-500 sm:ml-auto sm:w-auto">
            {assignments.length === 0
              ? `No assigned events in ${format(month, "MMMM")}.`
              : selected.size === 0
                ? `${assignments.length} event${assignments.length === 1 ? "" : "s"} in ${format(month, "MMMM")}.`
                : `${visible.length} of ${assignments.length} events shown.`}
          </p>
        </div>
      )}

      <CoordinatorMonthCalendar
        assignments={visible}
        colorByCoordinator={colorByCoordinator}
        month={month}
        coordinatorNameOf={coordinatorNameOf}
        calendarDatesByDay={calendarDatesByDay(calendarDates.dates, gridFrom, gridTo)}
      />
    </>
  );
}

function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  return (
    <svg
      aria-hidden
      fill="none"
      height="14"
      stroke="currentColor"
      strokeWidth="2"
      viewBox="0 0 24 24"
      width="14"
    >
      <path
        d={direction === "left" ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// One column per coordinator: the original workload comparison, kept behind
// the Columns toggle.
async function ColumnsView({
  from,
  to,
  viewer,
}: {
  from: string | null;
  to: string | null;
  viewer: AssignmentViewer;
}) {
  const hasRange = Boolean(from || to);

  // Coordinator columns are the GHL staff coordinators — the same list the
  // reservation modal's Event Coordinator dropdown offers. Events assigned
  // to someone outside that list still get their own column via
  // groupByCoordinator. A coordinator gets their one column.
  // Festival/blackout dates in the chosen range, or the coming year.
  const today = venueDay(new Date());
  const [ghlUsers, allAssignments, calendarDates] = await Promise.all([
    viewer.everyone ? listGhlCoordinatorUsers() : Promise.resolve([]),
    listUpcomingAssignments({ from, to }),
    listCalendarDates({
      from: from ?? today,
      to: to ?? addDays(from ?? today, 365),
    }),
  ]);
  const assignments = assignmentsVisibleTo(allAssignments, viewer);

  const groups = groupByCoordinator(
    viewer.everyone
      ? [...ghlUsers.map((u) => u.name), UNASSIGNED]
      : [viewer.me?.name ?? UNASSIGNED],
    assignments,
  );

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form
          className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4"
          method="get"
        >
          <input name="view" type="hidden" value="columns" />
          <label className="grid gap-1 text-xs font-semibold text-slate-500">
            Event date from
            <input
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800"
              defaultValue={from ?? ""}
              name="from"
              type="date"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-slate-500">
            Event date to
            <input
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800"
              defaultValue={to ?? ""}
              name="to"
              type="date"
            />
          </label>
          <button className={buttonClasses("primary", "md")} type="submit">
            Apply
          </button>
          {hasRange ? (
            <Link
              className={buttonClasses("secondary", "md")}
              href="/admin/assignments?view=columns"
            >
              Clear
            </Link>
          ) : null}
          <p className="w-full text-xs text-slate-500 sm:ml-auto sm:w-auto">
            {hasRange
              ? `Showing events ${from ? `from ${format(new Date(`${from}T00:00:00`), "MMM d, yyyy")}` : ""}${from && to ? " " : ""}${to ? `through ${format(new Date(`${to}T00:00:00`), "MMM d, yyyy")}` : ""}.`
              : "Showing all upcoming events."}
          </p>
        </form>
        <div className="flex items-center gap-2">
          <AddCalendarDateButton available={calendarDates.available} />
          <ViewToggle view="columns" />
        </div>
      </div>

      <CalendarDateList dates={calendarDates.dates} />

      {groups.size === 0 ? (
        <EmptyState
          description="Coordinators come from your GoHighLevel users. Once GHL is configured and reservations are assigned a coordinator, workloads appear here."
          title="No coordinators yet"
        />
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-2">
          {[...groups.entries()].map(([coordinatorName, items]) => (
            <div
              key={coordinatorName}
              className="w-72 shrink-0 rounded-xl border border-slate-200 bg-white p-4"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <h2 className="truncate text-sm font-semibold text-slate-950">
                  {coordinatorName}
                </h2>
                <span className="inline-flex items-center rounded-sm bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600">
                  {items.length}
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {items.length === 0 ? (
                  <p className="py-2 text-xs text-slate-400">
                    {hasRange ? "No events in this range." : "No upcoming events."}
                  </p>
                ) : (
                  items.map((assignment) => (
                    <AssignmentCard
                      assignment={assignment}
                      key={assignment.id}
                    />
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
