// Guards for merge tags written inside an HTML tag, e.g. a template link
// <a href="{{event.name}}">. Stored HTML is sanitized, but the value a tag
// resolves to (an event name from the public website form) isn't, so a value
// like "javascript:…" would become a live link. Pure, so the admin editors'
// previews (client components) can use it without the sanitizer.
// Tests: tests/html/merge-tag-attribute-guard.test.mjs.

// True when `index` falls between a "<" and its ">", i.e. inside a tag's
// markup rather than in text. Sanitized HTML escapes ">" and "<" in text and
// attribute values, so the nearest unescaped bracket tells.
export function isInsideTag(html: string, index: number): boolean {
  const before = html.slice(0, index);
  return before.lastIndexOf("<") > before.lastIndexOf(">");
}

const SAFE_SCHEMES = new Set(["http", "https", "mailto", "tel"]);

// True when the value, used as a link target, would start a scheme other
// than http(s)/mailto/tel. Browsers ignore whitespace and control
// characters in a scheme ("java\tscript:"), so those are dropped first.
export function isUnsafeUrlValue(value: string): boolean {
  const compact = value.replace(/[\x00-\x20\x7f]/g, "");
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact)?.[1];
  return Boolean(scheme) && !SAFE_SCHEMES.has(scheme!.toLowerCase());
}
