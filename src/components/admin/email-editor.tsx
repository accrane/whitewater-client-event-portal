"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

// The conversations drawer's email reply box: a small formatting editor
// (bold, italic, underline, lists, links) whose HTML is sent as the email.
// Snippets go in with their own formatting through insertHtml. Pasted text
// keeps its structure (paragraphs, lists, bold, links) but loses fonts,
// colours and sizes, the same rules the server applies on send
// (sanitizeEmailHtml), so what's in the box is what the client gets.
//
// Uncontrolled contentEditable: the DOM owns the content and the parent
// gets the HTML through onChange.

export type EmailEditorHandle = {
  // Inserts at the caret (where it last was in the editor), or at the end.
  insertHtml: (html: string) => void;
  clear: () => void;
  focus: () => void;
};

type EmailEditorProps = {
  onChange: (html: string) => void;
  placeholder?: string;
  ref?: Ref<EmailEditorHandle>;
};

const BLOCK_TAGS = new Set(["P", "UL", "OL", "LI", "BLOCKQUOTE"]);
const INLINE_TAGS = new Set(["B", "STRONG", "I", "EM", "U", "A", "BR"]);
// Become paragraphs: editors lay lines out in divs, headings and table cells.
const PARAGRAPH_TAGS = new Set(["DIV", "H1", "H2", "H3", "H4", "H5", "H6", "TD", "TH"]);
const DROP_TAGS = new Set([
  "SCRIPT", "STYLE", "META", "LINK", "TITLE", "HEAD", "IMG", "SVG",
  "IFRAME", "OBJECT", "VIDEO", "AUDIO", "INPUT", "BUTTON", "SELECT", "TEXTAREA",
]);
const SAFE_HREF = /^(https?:|mailto:|tel:)/i;

export function EmailEditor({ onChange, placeholder, ref }: EmailEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  // The caret's last spot inside the editor, so a snippet picked from a menu
  // (which takes focus) still lands where the coordinator was typing.
  const savedRange = useRef<Range | null>(null);
  const [empty, setEmpty] = useState(true);

  const emitChange = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const isEmpty = !editor.textContent?.trim() && !editor.querySelector("li");
    setEmpty(isEmpty);
    onChange(isEmpty ? "" : editor.innerHTML);
  };

  // Track the caret while the editor has it.
  useEffect(() => {
    const handleSelectionChange = () => {
      const editor = editorRef.current;
      const selection = window.getSelection();
      if (
        editor &&
        selection &&
        selection.rangeCount > 0 &&
        editor.contains(selection.anchorNode)
      ) {
        savedRange.current = selection.getRangeAt(0).cloneRange();
      }
    };
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => document.removeEventListener("selectionchange", handleSelectionChange);
  }, []);

  // New lines are paragraphs, as in an email. The browser only follows that
  // once there's a paragraph to start from, so an empty box gets one (else
  // the first line is loose text with no gap under it).
  const startParagraph = () => {
    const editor = editorRef.current;
    if (!editor) return;
    document.execCommand("defaultParagraphSeparator", false, "p");
    if (editor.textContent?.trim() || editor.querySelector("li")) return;
    editor.innerHTML = "<p><br></p>";
    const selection = window.getSelection();
    const range = document.createRange();
    range.setStart(editor.firstChild!, 0);
    range.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(range);
  };

  // Puts focus and the caret back in the editor: the saved spot, or the end.
  const restoreCaret = () => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    startParagraph();
    const selection = window.getSelection();
    if (!selection) return;
    const range = savedRange.current;
    if (range && editor.contains(range.startContainer)) {
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
    if (selection.rangeCount === 0 || !editor.contains(selection.anchorNode)) {
      const end = document.createRange();
      end.selectNodeContents(editor);
      end.collapse(false);
      selection.removeAllRanges();
      selection.addRange(end);
    }
  };

  useImperativeHandle(ref, () => ({
    insertHtml: (html: string) => {
      const editor = editorRef.current;
      if (!editor) return;
      const clean = cleanEmailHtml(html);
      if (!editor.textContent?.trim()) {
        // An empty box takes the snippet as it is, without the stray empty
        // paragraph the browser would keep in front of it.
        editor.innerHTML = clean;
        savedRange.current = null;
        restoreCaret();
      } else {
        restoreCaret();
        document.execCommand("insertHTML", false, clean);
      }
      emitChange();
    },
    clear: () => {
      if (editorRef.current) editorRef.current.innerHTML = "";
      savedRange.current = null;
      emitChange();
    },
    focus: restoreCaret,
  }));

  const exec = (command: string, value?: string) => {
    restoreCaret();
    document.execCommand(command, false, value);
    emitChange();
  };

  const addLink = () => {
    restoreCaret();
    const selection = window.getSelection();
    const selected = selection?.toString().trim() ?? "";
    const typed = window.prompt(
      "Link address (web address, email or phone):",
      /^https?:\/\//i.test(selected) ? selected : "https://",
    );
    const href = normalizeHref(typed);
    if (!href) return;
    restoreCaret();
    if (selected) {
      document.execCommand("createLink", false, href);
    } else {
      // Nothing selected: the address itself becomes the link text.
      document.execCommand(
        "insertHTML",
        false,
        `<a href="${escapeAttribute(href)}">${escapeText(href.replace(/^mailto:|^tel:/i, ""))}</a>`,
      );
    }
    emitChange();
  };

  return (
    <div className="flex min-h-0 flex-col rounded-lg border border-slate-300 bg-white lg:flex-1">
      <div className="flex flex-wrap items-center gap-0.5 rounded-t-lg border-b border-slate-200 bg-slate-50 px-1.5 py-1">
        <ToolbarButton label="Bold (⌘B)" onClick={() => exec("bold")}>
          <span className="font-bold">B</span>
        </ToolbarButton>
        <ToolbarButton label="Italic (⌘I)" onClick={() => exec("italic")}>
          <span className="font-serif italic">I</span>
        </ToolbarButton>
        <ToolbarButton label="Underline (⌘U)" onClick={() => exec("underline")}>
          <span className="underline">U</span>
        </ToolbarButton>
        <span aria-hidden className="mx-1 h-4 w-px bg-slate-300" />
        <ToolbarButton label="Bulleted list" onClick={() => exec("insertUnorderedList")}>
          <ListIcon />
        </ToolbarButton>
        <ToolbarButton label="Numbered list" onClick={() => exec("insertOrderedList")}>
          <NumberedListIcon />
        </ToolbarButton>
        <ToolbarButton label="Link (⌘K)" onClick={addLink}>
          <LinkIcon />
        </ToolbarButton>
        <span aria-hidden className="mx-1 h-4 w-px bg-slate-300" />
        <ToolbarButton
          label="Clear formatting"
          onClick={() => {
            exec("removeFormat");
            exec("unlink");
          }}
        >
          <ClearIcon />
        </ToolbarButton>
      </div>

      <div className="relative min-h-0 flex-1">
        {empty && placeholder ? (
          <p className="pointer-events-none absolute left-3 top-2 text-sm leading-6 text-slate-400">
            {placeholder}
          </p>
        ) : null}
        <div
          aria-label="Email message"
          aria-multiline
          className="h-full min-h-28 overflow-y-auto px-3 py-2 text-sm leading-6 text-slate-800 outline-none lg:min-h-48 [&_a]:text-blue-700 [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-slate-300 [&_blockquote]:pl-3 [&_li]:my-0.5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-0 [&_p+p]:mt-3 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6"
          contentEditable
          onBlur={emitChange}
          onFocus={startParagraph}
          onInput={emitChange}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
              event.preventDefault();
              addLink();
            }
          }}
          onPaste={(event) => {
            const html = event.clipboardData.getData("text/html");
            if (!html) return; // plain text pastes as plain text
            event.preventDefault();
            document.execCommand("insertHTML", false, cleanEmailHtml(html));
            emitChange();
          }}
          ref={editorRef}
          role="textbox"
          suppressContentEditableWarning
        />
      </div>
    </div>
  );
}

// Same rules as the server's sanitizeEmailHtml, done with the browser's own
// parser so pasted text looks right in the box before it's sent. Google Docs
// and Word mark bold/italic with styles rather than tags; those become
// <strong>/<em> before styles are dropped.
function cleanEmailHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const out = document.createElement("div");
  appendClean(doc.body, out);
  return out.innerHTML
    .replace(/<p>(\s*<p>)+/g, "<p>")
    .replace(/<\/p>(\s*<\/p>)+/g, "</p>")
    .replace(/<p>\s*<\/p>/g, "")
    .trim();
}

function appendClean(source: Node, target: Node) {
  for (const node of Array.from(source.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      target.appendChild(document.createTextNode(node.textContent ?? ""));
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue; // comments
    const element = node as HTMLElement;
    const tag = element.tagName.toUpperCase();
    if (DROP_TAGS.has(tag)) continue;

    let next: Node = target;
    if (BLOCK_TAGS.has(tag) || INLINE_TAGS.has(tag) || PARAGRAPH_TAGS.has(tag)) {
      const name = PARAGRAPH_TAGS.has(tag) ? "p" : tag.toLowerCase();
      // Google Docs wraps a whole paste in <b style="font-weight:normal">.
      const fakeBold =
        (tag === "B" || tag === "STRONG") && /font-weight:\s*(normal|400)/i.test(element.getAttribute("style") ?? "");
      if (!fakeBold) {
        const clean = document.createElement(name);
        if (tag === "A") {
          const href = element.getAttribute("href")?.trim() ?? "";
          if (SAFE_HREF.test(href)) clean.setAttribute("href", href);
        }
        target.appendChild(clean);
        next = clean;
      }
    }

    // Bold and italic set by style (span style="font-weight:700").
    const style = element.getAttribute("style") ?? "";
    if (tag !== "B" && tag !== "STRONG" && /font-weight:\s*(bold|[6-9]00)/i.test(style)) {
      const strong = document.createElement("strong");
      next.appendChild(strong);
      next = strong;
    }
    if (tag !== "I" && tag !== "EM" && /font-style:\s*italic/i.test(style)) {
      const em = document.createElement("em");
      next.appendChild(em);
      next = em;
    }

    if (tag !== "BR") appendClean(element, next);
  }
}

function normalizeHref(value: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === "https://") return null;
  if (SAFE_HREF.test(trimmed)) return trimmed;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return `mailto:${trimmed}`;
  if (/^\+?[\d\s().-]{7,}$/.test(trimmed)) return `tel:${trimmed.replace(/[^\d+]/g, "")}`;
  if (/^[^\s]+\.[^\s]+$/.test(trimmed)) return `https://${trimmed}`;
  return null;
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttribute(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;");
}

function ToolbarButton({
  children,
  label,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      aria-label={label}
      className="flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-sm text-slate-600 transition hover:bg-slate-200 hover:text-slate-900"
      // Keep the editor's selection so the command applies where it was.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      title={label}
      type="button"
    >
      {children}
    </button>
  );
}

function ListIcon() {
  return (
    <svg aria-hidden className="h-4 w-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth={2} viewBox="0 0 24 24">
      <path d="M9 6h11M9 12h11M9 18h11" />
      <circle cx="4.5" cy="6" fill="currentColor" r="1" stroke="none" />
      <circle cx="4.5" cy="12" fill="currentColor" r="1" stroke="none" />
      <circle cx="4.5" cy="18" fill="currentColor" r="1" stroke="none" />
    </svg>
  );
}

function NumberedListIcon() {
  return (
    <svg aria-hidden className="h-4 w-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth={2} viewBox="0 0 24 24">
      <path d="M10 6h10M10 12h10M10 18h10" />
      <path d="M4 5l1-1v4M3.5 14h2.5l-2.5 3h2.5" strokeWidth={1.5} />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg aria-hidden className="h-4 w-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} viewBox="0 0 24 24">
      <path d="M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1" />
      <path d="M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1" />
    </svg>
  );
}

function ClearIcon() {
  return (
    <svg aria-hidden className="h-4 w-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} viewBox="0 0 24 24">
      <path d="M6 5h12M12 5l-3 14M5 19l14-14" />
    </svg>
  );
}
