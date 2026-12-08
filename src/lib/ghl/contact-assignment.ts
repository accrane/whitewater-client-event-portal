// Which GHL user each contact should be assigned to, derived from the
// opportunities in the sales pipeline. The portal treats the opportunity's
// assigned user as the event's coordinator, and GHL's contact-level
// "Assigned To" (what the Contacts list and contact-owner workflow steps
// read) has to match it: a coordinator assigned in the portal writes both
// (see assignOpportunityCoordinator), and the one-time backfill script uses
// this planner to catch up every contact that already has a coordinator.
//
// Import-free so the tests can load it directly.

export type AssignableOpportunity = {
  id: string;
  contactId: string | null;
  assignedTo: string | null;
  status: string | null;
  createdAt: string | null;
};

export type ContactAssignmentPlan = {
  contactId: string;
  ghlUserId: string;
  // The opportunity whose assignee won, for the audit trail.
  opportunityId: string;
};

// Open deals outrank closed ones; among equals the newest opportunity wins,
// so a repeat client is assigned to whoever is working their current event.
function rank(opportunity: AssignableOpportunity): number {
  return opportunity.status?.toLowerCase() === "open" ? 1 : 0;
}

function newerFirst(a: AssignableOpportunity, b: AssignableOpportunity): number {
  const byRank = rank(b) - rank(a);
  if (byRank !== 0) return byRank;
  return (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
}

// One assignment per contact, from the opportunities that actually carry an
// assignee. Contacts whose opportunities are all unassigned are left out —
// the backfill never clears an existing contact owner.
export function planContactAssignments(
  opportunities: AssignableOpportunity[],
): ContactAssignmentPlan[] {
  const winners = new Map<string, AssignableOpportunity>();

  for (const opportunity of [...opportunities].sort(newerFirst)) {
    const contactId = opportunity.contactId?.trim();
    const ghlUserId = opportunity.assignedTo?.trim();
    if (!contactId || !ghlUserId) continue;
    if (!winners.has(contactId)) winners.set(contactId, opportunity);
  }

  return [...winners.entries()].map(([contactId, opportunity]) => ({
    contactId,
    ghlUserId: opportunity.assignedTo!.trim(),
    opportunityId: opportunity.id,
  }));
}

export type LinkableOpportunity = AssignableOpportunity & {
  // The portal event made for this opportunity, if any.
  eventId: string | null;
};

export type ContactEventLinkPlan = {
  contactId: string;
  eventId: string;
  opportunityId: string;
};

// Which event each contact's Event Link should point to (see
// src/lib/ghl/event-link.ts), by the same rule as the coordinator: the open
// deal over a closed one, then the newest. Opportunities with no portal event
// are left out.
export function planContactEventLinks(
  opportunities: LinkableOpportunity[],
): ContactEventLinkPlan[] {
  const winners = new Map<string, LinkableOpportunity>();

  for (const opportunity of [...opportunities].sort(newerFirst)) {
    const contactId = opportunity.contactId?.trim();
    const eventId = opportunity.eventId?.trim();
    if (!contactId || !eventId) continue;
    if (!winners.has(contactId)) winners.set(contactId, opportunity);
  }

  return [...winners.entries()].map(([contactId, opportunity]) => ({
    contactId,
    eventId: opportunity.eventId!.trim(),
    opportunityId: opportunity.id,
  }));
}
