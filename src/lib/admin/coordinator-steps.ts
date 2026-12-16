// The rules behind an event's Coordinator Steps tab: which steps an event
// has, which are done, which one is next, and what is overdue.
//
// Every step is worked out from what the portal already knows (the event,
// its rooms, contracts, checklist, schedule, GHL stage and the snippets sent
// from the conversations drawer), so an event shows the right position
// without anyone keeping a list. A coordinator can also tick a step by hand
// (event_step_marks) for what the portal can't see: a call, a message sent
// from GHL, a step that doesn't apply.
//
// Import-free so the rules are testable directly.

export type StepKey =
  | "coordinator_assigned"
  | "welcome_sent"
  | "room_held"
  | "details_filled"
  | "proposal_created"
  | "proposal_approved"
  | "portal_launched"
  | "proposal_sent"
  | "contract_signed"
  | "first_payment"
  | "checklist_set_up"
  | "schedule_set_up"
  | "facilitator"
  | "submissions_reviewed"
  | "reminder_3_weeks"
  | "reminders_automatic"
  | "post_event";

export type StepGroupKey =
  | "reach_out"
  | "plan"
  | "proposal"
  | "booked"
  | "prep"
  | "messages";

// Where a step's button takes the coordinator. The page turns these into
// links (or the conversations drawer).
export type StepAction =
  | "conversations"
  | "details"
  | "rooms"
  | "contracts"
  | "launch"
  | "checklist"
  | "schedule"
  | "facilitator"
  | "review";

export type StepMarkStatus = "done" | "na";

export type StepMark = {
  status: StepMarkStatus;
  markedBy: string | null;
  markedAt: string;
};

export type StepContract = {
  status: string;
  pandadocStatus: string | null;
  payByCheckAt: string | null;
};

export type CoordinatorStepsInput = {
  // Venue day (YYYY-MM-DD) and the current instant.
  today: string;
  now: number;
  createdAt: string;
  eventDate: string | null;
  eventEndDate: string | null;
  expedited: boolean;
  inquirySource: "form" | "phone" | "salesforce";
  // An event imported from Salesforce: what its PandaDoc documents there
  // show. Its welcome and proposal happened in Salesforce; signing and
  // payment tick only when a document says so. null for every other event.
  salesforce: { signed: boolean; paid: boolean } | null;
  coordinatorName: string | null;
  // The GHL opportunity's stage name and status; null when unknown.
  stageName: string | null;
  opportunityStatus: string | null;
  // Someone on staff has written to the contact by hand.
  staffWroteByHand: boolean;
  // Names of the GHL snippets sent to this event's contact from the portal.
  snippetsSent: readonly string[];
  numberOfGuests: number | null;
  arrivalTime: string | null;
  meetingLocation: string | null;
  roomCount: number;
  contracts: readonly StepContract[];
  launched: boolean;
  checklistSectionCount: number;
  scheduleItemCount: number;
  hasFacilitator: boolean;
  // Client submissions waiting for a look: uploads, vendors, a submitted
  // facilitator, checklist sections marked ready.
  reviewWaiting: number;
  marks: Partial<Record<StepKey, StepMark>>;
};

export type StepStatus =
  // Done, by the data or by hand.
  | "done"
  // Doesn't apply to this event (ticked N/A).
  | "na"
  // The first step still to do.
  | "next"
  | "todo"
  // GHL does it on its own; never counted.
  | "automatic";

export type CoordinatorStep = {
  key: StepKey;
  group: StepGroupKey;
  label: string;
  // One line on where the step stands or what to do.
  detail: string;
  status: StepStatus;
  // "auto" when the portal saw it happen; "manual" when someone ticked it.
  doneBy: "auto" | "manual" | null;
  mark: StepMark | null;
  // YYYY-MM-DD the step is due, when it has a deadline.
  due: string | null;
  // Whole days past due (or past the reply window) while still to do.
  overdueDays: number | null;
  action: StepAction | null;
  actionLabel: string | null;
  // Can be ticked by hand (and whether N/A is offered).
  canMark: boolean;
  canMarkNotApplicable: boolean;
};

export type CoordinatorStepGroup = {
  key: StepGroupKey;
  label: string;
  steps: CoordinatorStep[];
  done: number;
  total: number;
};

export type CoordinatorSteps = {
  groups: CoordinatorStepGroup[];
  next: CoordinatorStep | null;
  done: number;
  total: number;
};

export const STEP_GROUP_LABELS: Record<StepGroupKey, string> = {
  reach_out: "Reach out",
  plan: "Plan",
  proposal: "Proposal",
  booked: "Booked",
  prep: "Event prep",
  messages: "Client messages",
};

export const STEP_KEYS: readonly StepKey[] = [
  "coordinator_assigned",
  "welcome_sent",
  "room_held",
  "details_filled",
  "proposal_created",
  "proposal_approved",
  "portal_launched",
  "proposal_sent",
  "contract_signed",
  "first_payment",
  "checklist_set_up",
  "schedule_set_up",
  "facilitator",
  "submissions_reviewed",
  "reminder_3_weeks",
  "reminders_automatic",
  "post_event",
];

export function isStepKey(value: string): value is StepKey {
  return (STEP_KEYS as readonly string[]).includes(value);
}

// Steps a coordinator can tick by hand. Not the automatic reminders (nothing
// to do) and not the review step: each submission has its own "reviewed"
// button, and a tick here would hide whatever the client sends next.
export function canMarkStep(key: StepKey): boolean {
  return key !== "reminders_automatic" && key !== "submissions_reviewed";
}

export function canMarkStepNotApplicable(key: StepKey): boolean {
  return key === "facilitator";
}

// The same deadlines the dashboard uses (contractDeadlineState): signed three
// weeks out and paid two weeks out; an expedited event three days and one.
export const CONTRACT_SIGNED_DAYS_BEFORE = 21;
export const CONTRACT_SIGNED_DAYS_BEFORE_EXPEDITED = 3;
export const FIRST_PAYMENT_DAYS_BEFORE = 14;
export const FIRST_PAYMENT_DAYS_BEFORE_EXPEDITED = 1;
// GHL's "Step 5: 3 Weeks Before Event" and "Step 8: Post-Event" workflows
// only notify staff on these days; the coordinator sends the message.
export const REMINDER_DAYS_BEFORE = 21;
export const POST_EVENT_DAYS_AFTER = 1;
// The Opportunities card's "Not contacted" window (NOT_CONTACTED_AFTER_HOURS).
export const WELCOME_WITHIN_HOURS = 24;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

function dayToUtcMs(day: string): number {
  return Date.UTC(
    Number(day.slice(0, 4)),
    Number(day.slice(5, 7)) - 1,
    Number(day.slice(8, 10)),
  );
}

function addDays(day: string, days: number): string {
  return new Date(dayToUtcMs(day) + days * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((dayToUtcMs(to) - dayToUtcMs(from)) / DAY_MS);
}

function isDay(value: string | null): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}/.test(value));
}

type Stage =
  | "new_inquiry"
  | "contacted"
  | "planning"
  | "proposal_sent"
  | "booked"
  | "lost";

const STAGE_BY_NAME: Record<string, Stage> = {
  "new inquiry": "new_inquiry",
  contacted: "contacted",
  planning: "planning",
  "proposal sent": "proposal_sent",
  booked: "booked",
  lost: "lost",
};

// A won opportunity has been through Booked whatever stage it sits in.
function readStage(input: CoordinatorStepsInput): Stage | null {
  if (input.opportunityStatus === "won") return "booked";
  const key = (input.stageName ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  return STAGE_BY_NAME[key] ?? null;
}

export function isWelcomeSnippet(name: string): boolean {
  return name.toLowerCase().includes("ec welcome");
}

export function isProposalSnippetName(name: string): boolean {
  return name.toLowerCase().includes("proposal");
}

export function isThreeWeekSnippet(name: string): boolean {
  return /\b3\s*weeks?\s*before\b/i.test(name);
}

export function isPostEventSnippet(name: string): boolean {
  return /\bpost[\s-]*event\b/i.test(name);
}

type Draft = {
  key: StepKey;
  group: StepGroupKey;
  label: string;
  autoDone: boolean;
  automatic?: boolean;
  doneDetail: string;
  todoDetail: string;
  due?: string | null;
  // Days overdue worked out some other way than a due date.
  overdueDays?: number | null;
  action: StepAction | null;
  actionLabel: string | null;
};

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function buildCoordinatorSteps(
  input: CoordinatorStepsInput,
): CoordinatorSteps {
  const stage = readStage(input);
  const contracts = input.contracts;
  const has = (...statuses: string[]) =>
    contracts.some((contract) => statuses.includes(contract.status));
  const signed = contracts.filter((contract) => contract.status === "completed");
  const paid = signed.some(
    (contract) =>
      contract.pandadocStatus === "document.paid" ||
      Boolean(contract.payByCheckAt),
  );
  const rejected = has("rejected") && !has("approval", "sent", "viewed", "completed");
  const sent = (matches: (name: string) => boolean) =>
    input.snippetsSent.some(matches);

  const eventDay = isDay(input.eventDate) ? input.eventDate.slice(0, 10) : null;
  const lastDay =
    isDay(input.eventEndDate) && eventDay && input.eventEndDate > eventDay
      ? input.eventEndDate.slice(0, 10)
      : eventDay;
  const before = (days: number) => (eventDay ? addDays(eventDay, -days) : null);

  const pastNewInquiry =
    stage === "contacted" ||
    stage === "planning" ||
    stage === "proposal_sent" ||
    stage === "booked";
  const sf = input.salesforce;
  const welcomeDone =
    input.staffWroteByHand || sent(isWelcomeSnippet) || pastNewInquiry || Boolean(sf);
  const IN_SALESFORCE = "Done in Salesforce, before the event moved to the portal.";
  const createdMs = Date.parse(input.createdAt);
  const hoursOpen = Number.isFinite(createdMs)
    ? (input.now - createdMs) / HOUR_MS
    : 0;
  // Website inquiries only: whoever took a phone inquiry has already spoken
  // to the client.
  const welcomeOverdue =
    input.inquirySource === "form" && hoursOpen > WELCOME_WITHIN_HOURS
      ? Math.max(1, Math.floor(hoursOpen / 24))
      : null;

  const missingDetails = [
    input.numberOfGuests ? null : "guest count",
    input.arrivalTime ? null : "arrival time",
    input.meetingLocation ? null : "meeting location",
  ].filter((part): part is string => part !== null);

  const drafts: Draft[] = [
    {
      key: "coordinator_assigned",
      group: "reach_out",
      label: "Coordinator assigned",
      autoDone: Boolean(input.coordinatorName),
      doneDetail: input.coordinatorName ?? "Assigned",
      todoDetail: "A manager assigns the coordinator.",
      action: "details",
      actionLabel: "Event details",
    },
    {
      key: "welcome_sent",
      group: "reach_out",
      label: "Welcome sent to the client",
      autoDone: welcomeDone,
      doneDetail: sf ? IN_SALESFORCE : "The client has heard from the team.",
      todoDetail:
        "Send the welcome from Conversations with an EC Welcome snippet.",
      overdueDays: welcomeOverdue,
      action: "conversations",
      actionLabel: "Open Conversations",
    },
    {
      key: "room_held",
      group: "plan",
      label: "Room held",
      autoDone: input.roomCount > 0,
      doneDetail: `${plural(input.roomCount, "room booking", "room bookings")} on this event.`,
      todoDetail: "Hold a room for the event. This moves the deal to Planning.",
      action: "rooms",
      actionLabel: "Room bookings",
    },
    {
      key: "details_filled",
      group: "plan",
      label: "Event details filled in",
      autoDone: missingDetails.length === 0,
      doneDetail: "Guest count, arrival time and meeting location are set.",
      todoDetail: `Still needed: ${missingDetails.join(", ")}.`,
      action: "details",
      actionLabel: "Event details",
    },
    {
      key: "proposal_created",
      group: "proposal",
      label: "Proposal created",
      autoDone: Boolean(sf) || has("approval", "rejected", "sent", "viewed", "completed"),
      doneDetail: sf ? IN_SALESFORCE : "A proposal is in PandaDoc.",
      todoDetail: "Build the proposal on the Contracts tab and send it for approval.",
      action: "contracts",
      actionLabel: "Contracts",
    },
    {
      key: "proposal_approved",
      group: "proposal",
      label: "Manager approved the proposal",
      autoDone: Boolean(sf) || has("sent", "viewed", "completed"),
      doneDetail: sf ? IN_SALESFORCE : "Approved in PandaDoc.",
      todoDetail: rejected
        ? "A manager rejected it. Read the notes, edit the contract and send it again."
        : "Waiting for a manager to approve it in PandaDoc.",
      action: "contracts",
      actionLabel: "Contracts",
    },
    {
      key: "portal_launched",
      group: "proposal",
      label: "Client portal launched",
      autoDone: input.launched,
      doneDetail: "The client has a portal link.",
      todoDetail:
        "Launch the portal so the client can open and sign the contract there.",
      action: "launch",
      actionLabel: "Launch portal",
    },
    {
      key: "proposal_sent",
      group: "proposal",
      label: "Proposal sent to the client",
      autoDone:
        Boolean(sf) ||
        stage === "proposal_sent" ||
        stage === "booked" ||
        sent(isProposalSnippetName) ||
        has("viewed", "completed"),
      doneDetail: sf ? IN_SALESFORCE : "The client has the proposal.",
      todoDetail:
        "Send it from Conversations with a Proposal snippet. This moves the deal to Proposal Sent.",
      action: "conversations",
      actionLabel: "Open Conversations",
    },
    {
      key: "contract_signed",
      group: "booked",
      label: "Contract signed",
      autoDone: signed.length > 0 || Boolean(sf?.signed),
      doneDetail:
        signed.length > 0
          ? `${plural(signed.length, "contract", "contracts")} signed.`
          : "Signed in PandaDoc while the event was in Salesforce.",
      todoDetail: "Ticks itself when the client signs in their portal.",
      due: before(
        input.expedited
          ? CONTRACT_SIGNED_DAYS_BEFORE_EXPEDITED
          : CONTRACT_SIGNED_DAYS_BEFORE,
      ),
      action: "contracts",
      actionLabel: "Contracts",
    },
    {
      key: "first_payment",
      group: "booked",
      label: "First payment received",
      autoDone: paid || Boolean(sf?.paid),
      doneDetail: paid
        ? "Paid in PandaDoc, paying by check, or the first installment received. The rooms are booked."
        : "Paid in PandaDoc while the event was in Salesforce. Check the remaining balance.",
      todoDetail:
        "Ticks itself when PandaDoc shows the payment. Paying by check, or on a PandaDoc payment plan? Mark it on the contract.",
      due: before(
        input.expedited
          ? FIRST_PAYMENT_DAYS_BEFORE_EXPEDITED
          : FIRST_PAYMENT_DAYS_BEFORE,
      ),
      action: "contracts",
      actionLabel: "Contracts",
    },
    {
      key: "checklist_set_up",
      group: "prep",
      label: "Client checklist set up",
      autoDone: input.checklistSectionCount > 0,
      doneDetail: `${plural(input.checklistSectionCount, "section", "sections")} on the checklist.`,
      todoDetail: "Apply the template, then edit the sections for this event.",
      action: "checklist",
      actionLabel: "Checklist",
    },
    {
      key: "schedule_set_up",
      group: "prep",
      label: "Schedule and notes set up",
      autoDone: input.scheduleItemCount > 0,
      doneDetail: `${plural(input.scheduleItemCount, "entry", "entries")} on the schedule.`,
      todoDetail: "Build the day's timeline and staff notes.",
      action: "schedule",
      actionLabel: "Schedule & Notes",
    },
    {
      key: "facilitator",
      group: "prep",
      label: "Event facilitator added, if needed",
      autoDone: input.hasFacilitator,
      doneDetail: "The client's on-site contact is on file.",
      todoDetail:
        "Add the client's on-site contact, or mark N/A if the group doesn't need one.",
      action: "facilitator",
      actionLabel: "Event facilitator",
    },
    {
      key: "submissions_reviewed",
      group: "prep",
      label: "Client submissions reviewed",
      autoDone: input.launched && input.reviewWaiting === 0,
      doneDetail: "Nothing from the client is waiting for review.",
      todoDetail:
        input.reviewWaiting > 0
          ? `${plural(input.reviewWaiting, "submission is", "submissions are")} waiting for review.`
          : "Once the portal is launched, what the client sends shows up here.",
      action: "review",
      actionLabel: "Review",
    },
    {
      key: "reminder_3_weeks",
      group: "messages",
      label: "Send the 3-week reminder",
      autoDone: sent(isThreeWeekSnippet),
      doneDetail: "Sent from Conversations.",
      todoDetail: "Send a 3 Weeks Before snippet from Conversations.",
      // An expedited event is booked inside that window.
      due: input.expedited ? null : before(REMINDER_DAYS_BEFORE),
      action: "conversations",
      actionLabel: "Open Conversations",
    },
    {
      key: "reminders_automatic",
      group: "messages",
      label: "2-day reminder and day-of text",
      autoDone: false,
      automatic: true,
      doneDetail: "",
      todoDetail:
        "GHL sends these on its own: an email (and a text) two days before, and a text on the day. Texts only go to clients who agreed to them.",
      action: null,
      actionLabel: null,
    },
    {
      key: "post_event",
      group: "messages",
      label: "Send the post-event follow-up",
      autoDone: sent(isPostEventSnippet),
      doneDetail: "Sent from Conversations.",
      todoDetail: "Send a Post-Event snippet from Conversations.",
      due: lastDay ? addDays(lastDay, POST_EVENT_DAYS_AFTER) : null,
      action: "conversations",
      actionLabel: "Open Conversations",
    },
  ];

  const steps = drafts.map((draft): CoordinatorStep => {
    const markable = canMarkStep(draft.key);
    const mark = markable ? (input.marks[draft.key] ?? null) : null;
    const due = draft.due ?? null;

    let status: StepStatus;
    let doneBy: CoordinatorStep["doneBy"] = null;
    if (draft.automatic) {
      status = "automatic";
    } else if (draft.autoDone) {
      status = "done";
      doneBy = "auto";
    } else if (mark?.status === "na" && canMarkStepNotApplicable(draft.key)) {
      status = "na";
      doneBy = "manual";
    } else if (mark) {
      status = "done";
      doneBy = "manual";
    } else {
      status = "todo";
    }

    const open = status === "todo";
    const overdueDays = !open
      ? null
      : due
        ? input.today > due
          ? daysBetween(due, input.today)
          : null
        : (draft.overdueDays ?? null);

    return {
      key: draft.key,
      group: draft.group,
      label: draft.label,
      detail:
        status === "done" && doneBy === "auto"
          ? draft.doneDetail
          : draft.todoDetail,
      status,
      doneBy,
      mark,
      due,
      overdueDays,
      action: draft.action,
      actionLabel: draft.actionLabel,
      canMark: markable,
      canMarkNotApplicable: canMarkStepNotApplicable(draft.key),
    };
  });

  // The first step still to do is the one to work on.
  const next = steps.find((step) => step.status === "todo") ?? null;
  if (next) next.status = "next";

  const counted = (step: CoordinatorStep) => step.status !== "automatic";
  const finished = (step: CoordinatorStep) =>
    step.status === "done" || step.status === "na";

  const groups = (Object.keys(STEP_GROUP_LABELS) as StepGroupKey[]).map(
    (key): CoordinatorStepGroup => {
      const groupSteps = steps.filter((step) => step.group === key);
      return {
        key,
        label: STEP_GROUP_LABELS[key],
        steps: groupSteps,
        done: groupSteps.filter(finished).length,
        total: groupSteps.filter(counted).length,
      };
    },
  );

  return {
    groups,
    next,
    done: steps.filter(finished).length,
    total: steps.filter(counted).length,
  };
}
