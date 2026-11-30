// Message bodies in the conversations drawer are plain text, and links in
// them arrive spelled out in full: "label (https://…)" from htmlToText,
// "label [https://…]" or "label <https://…>" from a plain-text email, or a
// bare URL in a text message. Printed whole, a tracking or unsubscribe link
// can run to several lines. This splits a body into text and link pieces so
// the drawer can show each link as a short chip (its site name) that still
// opens the full address.
//
// Import-free so the tests can load it directly.

export type MessagePiece =
  | { kind: "text"; text: string }
  | { kind: "link"; href: string; label: string };

const URL_PATTERN = String.raw`https?:\/\/[^\s<>\[\]()"']+`;

// A link wrapped in brackets, parentheses or angle brackets: the wrapper
// goes with the address.
const WRAPPED = String.raw`[\[(<]\s*(${URL_PATTERN})\s*[\])>]`;

// "…unsubscribe\n[https://…]": a wrapped link alone on its own line joins
// the end of the line above it, where its label is.
const WRAPPED_ALONE_ON_LINE = new RegExp(
  String.raw`\n[ \t]*(${WRAPPED})[ \t]*(?=\n|$)`,
  "g",
);

const LINK = new RegExp(`${WRAPPED}|(${URL_PATTERN})`, "g");

// Punctuation that ends a sentence rather than the address.
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;

// The site a link goes to, without "www.": what the chip shows.
export function linkLabel(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./i, "") || href;
  } catch {
    return href;
  }
}

function safeHref(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function splitMessageLinks(body: string): MessagePiece[] {
  const text = body.replace(WRAPPED_ALONE_ON_LINE, " $1");
  const pieces: MessagePiece[] = [];
  let last = 0;

  const pushText = (value: string) => {
    if (!value) return;
    const previous = pieces[pieces.length - 1];
    if (previous?.kind === "text") previous.text += value;
    else pieces.push({ kind: "text", text: value });
  };

  for (const match of text.matchAll(LINK)) {
    const start = match.index ?? 0;
    let raw = match[0];
    let address = match[1] ?? match[2] ?? "";
    let trailing = "";
    if (!match[1]) {
      // A bare address: sentence punctuation after it isn't part of it.
      trailing = TRAILING_PUNCTUATION.exec(address)?.[0] ?? "";
      address = address.slice(0, address.length - trailing.length);
      raw = address;
    }
    const href = safeHref(address);
    if (!href) continue;

    // The chip keeps its own gap, so the space before a wrapped link goes.
    const before = text.slice(last, start);
    pushText(match[1] ? before.replace(/[ \t]+$/, "") : before);
    pieces.push({ kind: "link", href, label: linkLabel(href) });
    pushText(trailing);
    last = start + raw.length + trailing.length;
  }
  pushText(text.slice(last));
  return pieces;
}
