// Do Not Disturb as GHL reports it on a contact, reduced to "can we reach
// them on this channel". Kept free of app imports so it can be unit tested.
export type GhlContactDnd = {
  // GHL's contact-level DND switch: every channel is off.
  all: boolean;
  // Per-channel DND (GHL Contact → DND settings), including opt-outs GHL
  // records itself when someone replies STOP.
  sms: boolean;
  email: boolean;
};

// GHL's per-channel statuses: "active" when DND is switched on in GHL, and
// "permanent" when the contact opted out themselves (a STOP text sets SMS
// and RCS to permanent). Both block the channel; only "inactive" (or no
// entry at all) leaves it open.
const BLOCKING_STATUSES = new Set(["active", "permanent"]);

// A contact that has never had DND touched carries no dnd fields at all.
export function parseDnd(contact: {
  dnd?: boolean;
  dndSettings?: Record<string, { status?: string } | undefined>;
}): GhlContactDnd {
  const all = contact.dnd === true;
  const blocked = (key: string) =>
    BLOCKING_STATUSES.has(
      contact.dndSettings?.[key]?.status?.trim().toLowerCase() ?? "",
    );
  return {
    all,
    sms: all || blocked("SMS"),
    email: all || blocked("Email"),
  };
}
