import "server-only";

import { appConfig } from "@/lib/env";
import { getGhlApiHeaders, ghlFetch } from "@/lib/ghl/client";
import { htmlToText } from "@/lib/ghl/html-text";
import { sanitizeEmailHtml } from "@/lib/html/sanitize";

// GHL Snippets (GHL Settings → Snippets; API "location templates"), read for
// the conversations drawer's "Insert snippet" menu — short email/SMS bodies
// staff paste into replies. They're inserted into the drawer's compose box so
// the coordinator can tweak them before sending: an email snippet as its
// formatted HTML (cleaned to paragraphs, lists, bold/italic and links), a
// text snippet as plain text. (GHL's email-builder
// templates are deliberately not offered here: they're marketing designs,
// not customer correspondence.)
//
// The list changes rarely and is location-wide, so it's cached per process
// for a few minutes: the Opportunities board can open dozens of drawers in
// a session and shouldn't hit GHL for the same list each time. The read
// needs its own Private Integration scope; a 401 is reported as a scope
// problem so the drawer can say exactly what to enable.

const CACHE_TTL_MS = 5 * 60 * 1000;

export type GhlSnippet = {
  id: string;
  name: string;
  channel: "Email" | "SMS";
  subject: string | null;
  // Plain text — email snippets arrive as HTML and are flattened here.
  body: string;
  // Email snippets only: the snippet's formatting, cleaned by
  // sanitizeEmailHtml. Null for texts.
  html: string | null;
};

export type TemplateListResult<T> =
  | { ok: true; items: T[] }
  | { ok: false; error: string };

type CacheEntry<T> = { expiresAt: number; result: TemplateListResult<T> };

let snippetCache: CacheEntry<GhlSnippet> | null = null;

function scopeError(feature: string, scope: string): string {
  return `${feature} are unavailable: the GHL integration token is missing the "${scope}" scope (enable it under Settings → Private Integrations in GHL).`;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

// Snippets, both channels, sorted by name. Always resolves — the drawer
// renders the error text inside its menu instead of failing to open.
export async function listGhlSnippets(
  options: { refresh?: boolean } = {},
): Promise<TemplateListResult<GhlSnippet>> {
  if (!options.refresh && snippetCache && snippetCache.expiresAt > Date.now()) {
    return snippetCache.result;
  }

  const result = await fetchSnippets();
  // Only cache successes; a scope fix should show up on the next open.
  if (result.ok) {
    snippetCache = { expiresAt: Date.now() + CACHE_TTL_MS, result };
  }
  return result;
}

async function fetchSnippets(): Promise<TemplateListResult<GhlSnippet>> {
  const { accessToken, apiBaseUrl, locationId } = appConfig.ghl;
  if (!accessToken || !locationId) {
    return { ok: false, error: "GHL is not configured." };
  }

  try {
    const response = await ghlFetch(
      // No `originId`: GHL treats it as a filter on the snippet's origin
      // record (an agency/parent id), not the location, and setting it to the
      // location id returns an empty list even when snippets exist.
      `${apiBaseUrl}/locations/${encodeURIComponent(locationId)}/templates?deleted=false&limit=100`,
      { headers: getGhlApiHeaders(accessToken) },
    );

    if (response.status === 401) {
      return {
        ok: false,
        error: scopeError("Snippets", "locations/templates.readonly"),
      };
    }
    if (!response.ok) {
      return { ok: false, error: `GHL snippets lookup failed (${response.status}).` };
    }

    const data = (await response.json()) as {
      templates?: unknown[];
    };

    const snippets: GhlSnippet[] = [];

    for (const raw of data.templates ?? []) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      if (!row.id) continue;

      const type = String(row.type ?? "").toLowerCase();
      const channel: GhlSnippet["channel"] | null =
        type === "email" ? "Email" : type === "sms" ? "SMS" : null;
      if (!channel) continue;

      const template =
        row.template && typeof row.template === "object"
          ? (row.template as Record<string, unknown>)
          : {};

      // SMS snippets carry `body`; email snippets carry `html` (builder) or
      // `body` (plain editor) plus a subject.
      const rawBody =
        stringOrNull(template.html) ??
        stringOrNull(template.body) ??
        stringOrNull(row.body) ??
        "";
      const isHtml = /<[a-z][\s\S]*>/i.test(rawBody);
      const body = isHtml ? htmlToText(rawBody) : rawBody;
      if (!body) continue;
      const html =
        channel === "Email" && isHtml ? sanitizeEmailHtml(rawBody) || null : null;

      snippets.push({
        id: String(row.id),
        name: stringOrNull(row.name) ?? "Untitled snippet",
        channel,
        subject: stringOrNull(template.subject),
        body,
        html,
      });
    }

    return {
      ok: true,
      items: snippets.sort((a, b) => a.name.localeCompare(b.name)),
    };
  } catch (error) {
    console.error("GHL snippets lookup failed", error);
    return { ok: false, error: "GHL snippets lookup failed." };
  }
}
