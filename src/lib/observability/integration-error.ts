// How a failed background sync (an integration_logs row with status "error")
// is described to Sentry. Pure, so it's tested directly:
// tests/observability/integration-error.test.mjs.

// The HTTP status a vendor client put in its error text: "GHL responded
// 404: …", "PandaDoc refused this action (403): …". Only the number leaves
// here; the rest of the text can hold client contact data.
export function vendorStatus(details: unknown): string | null {
  if (!details || typeof details !== "object" || Array.isArray(details)) return null;
  const error = (details as Record<string, unknown>).error;
  if (typeof error !== "string") return null;
  // The status always comes before the vendor's own response body.
  const ours = error.split("{")[0];
  return ours.match(/(?:\bresponded |\()([45]\d\d)\b/)?.[1] ?? null;
}

// A real Error named after the event type. Sentry titles a bare message by
// the function that sent it, which is minified in production ("h.direction").
export function buildIntegrationError(eventType: string, message: string): Error {
  const error = new Error(message);
  error.name = eventType;
  return error;
}
