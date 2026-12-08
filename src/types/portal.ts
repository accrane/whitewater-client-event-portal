export type GhlEventSnapshot = {
  eventName?: string;
  eventType?: string;
  // The inquiry's Company/Organization Name (GHL opportunity field), or the
  // contact's company when the field is blank. Fills PandaDoc's Account.Name.
  companyName?: string;
  // First day: GHL's Date of Interest, synced both ways.
  eventDate?: string;
  // Last day of a multi-day event (absent for one day). App-only: GHL has
  // no field for it; a GHL date change shifts it to keep the event's length.
  eventEndDate?: string;
  arrivalTime?: string;
  meetingLocation?: string;
  // GHL opportunity monetaryValue; admin-only in the UI, synced both ways.
  value?: number;
  // GHL opportunity.number_of_guests custom field, synced both ways.
  numberOfGuests?: number;
  // GHL opportunity.activity_pass_count custom field, synced both ways.
  activityPassCount?: number;
  // GHL opportunity.number_of_parking_passes custom field, synced both ways.
  numberOfParkingPasses?: number;
  // GHL opportunity.number_of_storage_bins custom field, synced both ways.
  numberOfStorageBins?: number;
  // The event's coordinator (GHL assigned user). Stored under the legacy
  // "planner" key, which existing event snapshots already use.
  planner?: {
    id?: string;
    name?: string;
    email?: string;
    phone?: string | null;
  };
  contact?: {
    name?: string;
    email?: string;
    phone?: string | null;
  };
  // On-site event facilitator (large corporate events may have one besides
  // the inquiry contact). App-authoritative: edits here mirror to the GHL
  // opportunity facilitator_* fields and a tagged GHL contact, never back.
  facilitator?: {
    name?: string;
    email?: string;
    phone?: string | null;
    // "needs_review" after a client portal submission; "confirmed" once a
    // coordinator saves or reviews it.
    status?: string;
    ghlContactId?: string | null;
    // True when the facilitator is the event's primary contact — contact
    // details were copied from the live GHL contact on save.
    sameAsContact?: boolean;
  };
  links?: {
    // GHL's Proposal Link / Revised Proposal Link: the Customer View links
    // of the first proposal and of the latest order change after it.
    proposal?: string;
    revisedProposal?: string;
    contract?: string;
    invoice?: string;
    payment?: string;
  };
  paymentStatus?: string;
};

export type PortalEventStatus = "draft" | "launched" | "expired" | "archived";

export type ChecklistItemStatus =
  | "not_completed"
  | "needs_review"
  | "completed"
  | "not_applicable";
