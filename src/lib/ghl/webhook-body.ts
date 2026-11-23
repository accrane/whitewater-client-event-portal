// GHL's workflow *Webhook* action delivers its Custom Data pairs in one of two
// shapes. The older one puts each pair at the top level of the JSON body, next
// to GHL's standard data; the current one nests them under `customData`. The
// Step 1 inquiry workflow switched shapes when it was re-saved on 2026-11-19,
// and every delivery after that was rejected for a missing
// `ghl_opportunity_id`. Routes read the flattened body, so either shape works.
//
// Import-free so the tests can load it directly.

type Body = Record<string, unknown>;

// Lift the nested `customData` pairs to the top level. A non-empty top-level
// value wins over a nested one; empty nested values never overwrite anything.
export function flattenGhlCustomData(body: Body): Body {
  const nested = body.customData;
  if (!isRecord(nested)) return body;

  const flattened: Body = { ...body };
  for (const [key, value] of Object.entries(nested)) {
    if (isBlank(value)) continue;
    if (!isBlank(flattened[key])) continue;
    flattened[key] = value;
  }
  return flattened;
}

// When the workflow has an opportunity in context, GHL's standard data
// describes it at the top level: `id` is the opportunity's id, alongside
// `pipeline_id`, `opportunity_name` and `pipleline_stage` (GHL's spelling).
// Trust `id` only when those opportunity markers are present and it isn't the
// contact's id.
export function standardDataOpportunityId(body: Body): string | undefined {
  const id = optionalString(body.id);
  if (!id) return undefined;

  const looksLikeOpportunity =
    optionalString(body.pipeline_id) !== undefined ||
    optionalString(body.opportunity_name) !== undefined;
  if (!looksLikeOpportunity) return undefined;

  if (id === optionalString(body.contact_id)) return undefined;
  if (id === optionalString(body.ghl_contact_id)) return undefined;
  return id;
}

function isRecord(value: unknown): value is Body {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  );
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}
