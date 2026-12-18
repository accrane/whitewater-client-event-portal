import "server-only";

import { sanitizeRichHtml } from "@/lib/html/sanitize";
import { resolveMergeTags, type MergeTagContext } from "@/lib/merge-tags";

// Server-side render of rich text with merge tags: resolve the tags, then
// sanitize again, because resolved values (an event name from the public
// website form, a GHL field) were never sanitized themselves. Use this
// wherever resolved HTML is shown on a server page (the client portal).
export function renderMergeTagHtml(
  html: string | null | undefined,
  context: MergeTagContext,
): string {
  return sanitizeRichHtml(resolveMergeTags(html ?? "", context));
}
