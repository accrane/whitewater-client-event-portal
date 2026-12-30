import sanitizeHtml from "sanitize-html";

// Schedule tile notes and checklist FAQ sections are rich text written in the
// admin WYSIWYG and rendered as HTML on admin pages and on the client portal.
// Everything goes through here on save and again on read (rows saved before
// this existed are cleaned when they load), so the HTML can only carry
// formatting: paragraphs, line breaks, lists, bold/italic, links and images.
// Inline styles, classes, scripts, event handlers, iframes and forms are
// removed — text pasted from other apps keeps its structure and takes the
// portal's own fonts and colors. Tests: tests/html/sanitize.test.mjs.

// Images are either uploads the editor embedded (data URLs) or https links.
const IMAGE_SRC = /^(?:https:\/\/|data:image\/(?:png|jpe?g|gif|webp);base64,)/i;

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "p", "div", "br", "hr", "span",
    "b", "strong", "i", "em", "u", "s", "strike", "sub", "sup",
    "ul", "ol", "li",
    "h1", "h2", "h3", "h4", "blockquote", "code", "pre",
    "a", "img",
  ],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    img: ["src", "alt"],
  },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesByTag: { img: ["https", "data"] },
  allowProtocolRelative: false,
  // Links open outside the portal and don't hand it the client's URL.
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, target: "_blank", rel: "noopener noreferrer" },
    }),
  },
  // An image with no usable source is just a broken box; drop it.
  exclusiveFilter: (frame) =>
    frame.tag === "img" && !IMAGE_SRC.test(frame.attribs.src ?? ""),
};

export function sanitizeRichHtml(html: string | null | undefined): string {
  if (!html) return "";
  // Match how the browser serializes the editor (`<br>`, not `<br />`, and
  // non-breaking spaces as &nbsp;) so a note that comes back unedited still
  // compares equal and the editor doesn't show unsaved changes. " />" can only
  // be a tag ending here: the sanitizer escapes ">" in text and attributes.
  return sanitizeHtml(html, OPTIONS)
    .replace(/ \/>/g, ">")
    .replace(/\u00a0/g, "&nbsp;");
}

// Email bodies written in the conversations drawer's editor (and GHL email
// snippets inserted into it) go out as HTML. Only structure survives:
// paragraphs, line breaks, lists, bold/italic/underline and links. Fonts,
// colours, sizes, classes, images and tables are removed, so every email
// takes the one font wrapEmailBody sets and reads the same in any inbox.
// Tests: tests/html/sanitize.test.mjs.
const EMAIL_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "p", "br", "ul", "ol", "li",
    "b", "strong", "i", "em", "u",
    "a", "blockquote",
  ],
  allowedAttributes: { a: ["href"] },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowProtocolRelative: false,
  // Editors wrap lines in <div>s and headings carry no meaning here; both
  // become paragraphs. Everything else not allowed is unwrapped, keeping
  // its text.
  transformTags: {
    div: "p",
    h1: "p",
    h2: "p",
    h3: "p",
    h4: "p",
    h5: "p",
    h6: "p",
    // Snippets built in GHL's email builder lay text out in tables: each
    // cell becomes a paragraph so neighbouring cells don't run together.
    td: "p",
    th: "p",
  },
  nonTextTags: ["style", "script", "textarea", "option", "noscript", "head", "title"],
};

export function sanitizeEmailHtml(html: string | null | undefined): string {
  if (!html) return "";
  return (
    sanitizeHtml(html, EMAIL_OPTIONS)
      .replace(/ \/>/g, ">")
      // Chrome's editor puts a list made from a line inside that line's
      // paragraph; a list can't sit in a paragraph, and inboxes show the
      // stray paragraph as an extra gap.
      .replace(/<p>\s*(<(?:ul|ol)>)/g, "$1")
      .replace(/(<\/(?:ul|ol)>)\s*<\/p>/g, "$1")
      // Cells and divs holding their own paragraphs leave <p> inside <p>.
      .replace(/<p>(\s*<p>)+/g, "<p>")
      .replace(/<\/p>(\s*<\/p>)+/g, "</p>")
      // A paragraph left empty by the cleanup ("<p></p>") would be a stray
      // gap; one holding only a line break is a deliberate blank line.
      .replace(/<p>\s*<\/p>/g, "")
      // GHL's editor wraps each list item in its own paragraph, which adds
      // a gap under every bullet in most inboxes.
      .replace(
        /<li>\s*<p>((?:(?!<\/?p>|<\/?li>)[\s\S])*)<\/p>\s*<\/li>/g,
        "<li>$1</li>",
      )
      // A line break closing a paragraph ("Best regards,<br></p>") is an
      // editor leftover that shows as an extra blank line.
      .replace(/(?<!<p>)<br>\s*<\/p>/g, "</p>")
      .trim()
  );
}

// A past email as shown in the conversations drawer. Takes the output of
// sanitizeEmailHtml (then linkifyHtml), so the only attribute present is a
// link's href. Blank-line spacers go, since the drawer spaces paragraphs
// itself; a link printed as its own address shows just the site name; links
// open in a new tab.
export function messageDisplayHtml(cleaned: string): string {
  return cleaned
    .replace(/&nbsp;|\u00a0/g, " ")
    .replace(/<p>(?:\s|<br>|<\/?(?:b|strong|i|em|u)>)*<\/p>/g, "")
    .replace(/(^|<\/(?:p|ul|ol|blockquote)>)(?:\s*<br>)+/g, "$1")
    .replace(/(?:<br>\s*)+(?=<(?:p|ul|ol|blockquote)>|$)/g, "")
    .replace(/(?:<br>\s*){3,}/g, "<br><br>")
    .replace(
      /<a href="([^"]*)">([\s\S]*?)<\/a>/g,
      (_, href: string, label: string) => {
        const site = /^\s*https?:\/\/(?:www\.)?([^/\s?#<]+)\S*\s*$/i.exec(label);
        return `<a href="${href}" title="${href}" target="_blank" rel="noopener noreferrer">${site ? site[1] : label}</a>`;
      },
    )
    .trim();
}
