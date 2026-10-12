// The cards on the client's portal Overview page that a coordinator can
// switch off per event (the "Client Card" list on the admin event page).
// Hidden keys are stored on events.portal_hidden_cards; anything not listed
// there shows. The hero with date, arrival time and meeting location always
// shows.
export const PORTAL_CARDS = [
  { key: "checklist", label: "Action checklist" },
  { key: "contracts", label: "Contracts" },
  { key: "summary", label: "Event summary" },
  { key: "coordinator", label: "Coordinator contact" },
  { key: "documents", label: "Documents and payment" },
  { key: "facilitator", label: "Event facilitator" },
  { key: "vendors", label: "Vendors and uploads" },
  { key: "room_layout", label: "Room layout" },
  { key: "meals", label: "Meal times and selections" },
] as const;

export type PortalCardKey = (typeof PORTAL_CARDS)[number]["key"];

const PORTAL_CARD_KEYS: readonly string[] = PORTAL_CARDS.map(
  (card) => card.key,
);

// Keeps only known card keys, once each, in the list's order. Anything else
// (an unknown key, a missing column, a non-array) is dropped, so a bad value
// can only ever show more, never hide something unexpected.
export function normalizeHiddenPortalCards(value: unknown): PortalCardKey[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return PORTAL_CARDS.map((card) => card.key).filter((key) =>
    value.includes(key),
  );
}

export function isPortalCardKey(value: string): value is PortalCardKey {
  return PORTAL_CARD_KEYS.includes(value);
}
