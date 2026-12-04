// Pure rules for "Edit contact" (name, email, phone on a GHL contact).
// Fixing a mistyped inquiry email is safe: the portal links an event to GHL
// by opportunity and contact id, never by email, so nothing else moves.

export type ContactEditInput = {
  firstName?: unknown;
  lastName?: unknown;
  email?: unknown;
  phone?: unknown;
};

export type ContactEdit = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function normalizeContactEdit(
  input: ContactEditInput,
): { ok: true; value: ContactEdit } | { ok: false; error: string } {
  const value: ContactEdit = {
    firstName: text(input.firstName, 100),
    lastName: text(input.lastName, 100),
    email: text(input.email, 254).toLowerCase(),
    phone: text(input.phone, 40),
  };
  if (!value.firstName && !value.lastName) {
    return { ok: false, error: "Enter a first or last name." };
  }
  if (value.email && !EMAIL_PATTERN.test(value.email)) {
    return { ok: false, error: "That email address doesn't look right." };
  }
  if (value.phone && value.phone.replace(/\D/g, "").length < 7) {
    return { ok: false, error: "That phone number looks too short." };
  }
  // GHL can't message a contact with neither.
  if (!value.email && !value.phone) {
    return { ok: false, error: "Keep an email address or a phone number." };
  }
  return { ok: true, value };
}

// GHL turns down an email or phone another contact already has (when the
// location doesn't allow duplicates) with a 400 whose `meta` names that
// contact. Say so plainly, with the other contact's name.
export function describeContactUpdateError(status: number, body: string): string {
  if (status === 401 || status === 403) {
    return "GoHighLevel didn't allow the change: the portal's GHL connection is missing the contacts write permission.";
  }
  let parsed: {
    message?: unknown;
    meta?: { contactName?: unknown; matchingField?: unknown };
  } | null = null;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }
  const message = typeof parsed?.message === "string" ? parsed.message : "";
  if (/duplicat/i.test(message) || parsed?.meta?.matchingField) {
    const field =
      typeof parsed?.meta?.matchingField === "string" &&
      /phone/i.test(parsed.meta.matchingField)
        ? "phone number"
        : "email address";
    const other =
      typeof parsed?.meta?.contactName === "string" && parsed.meta.contactName.trim()
        ? ` (${parsed.meta.contactName.trim()})`
        : "";
    return `Another GoHighLevel contact${other} already has this ${field}. Fix or merge that contact in GoHighLevel first.`;
  }
  const detail = message || body.slice(0, 200);
  return `GoHighLevel responded ${status}${detail ? `: ${detail}` : ""}`;
}

// The changed fields, for the integration log ("email: a → b").
export function contactEditChanges(
  before: { [K in keyof ContactEdit]?: string | null } | null,
  after: ContactEdit,
): Record<string, { from: string | null; to: string | null }> {
  const changes: Record<string, { from: string | null; to: string | null }> = {};
  for (const key of ["firstName", "lastName", "email", "phone"] as const) {
    const from = before?.[key]?.trim() || null;
    const to = after[key] || null;
    // An empty email or phone isn't sent (it doesn't clear GHL's value).
    if (!to && (key === "email" || key === "phone")) continue;
    if ((from ?? "").toLowerCase() !== (to ?? "").toLowerCase()) {
      changes[key] = { from, to };
    }
  }
  return changes;
}
