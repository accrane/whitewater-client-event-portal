"use client";

import { useEffect, useRef, useState } from "react";

import { Icon } from "@/components/ui/icon";
import { VENUE_TIME_ZONE } from "@/lib/dates/event-dates";

// A small note icon beside a rejected contract's badge. Click it for the
// manager's rejection notes from PandaDoc (who, when, what), in a popover
// — used on the Contracts page and the event's Contracts tab.

function formatWhen(iso: string | null): string | null {
  if (!iso) return null;
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: VENUE_TIME_ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(value);
}

export function ContractReviewNotesButton({
  notes,
  rejectedBy,
  rejectedAt,
  align = "start",
}: {
  notes: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  // Which edge of the button the popover hangs from.
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const when = formatWhen(rejectedAt);
  const trimmed = notes?.trim() || null;

  return (
    <span className="relative inline-flex" ref={rootRef}>
      <button
        aria-expanded={open}
        aria-label="Show the manager's rejection notes"
        className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-red-300 bg-white text-red-700 transition hover:bg-red-50"
        onClick={(event) => {
          // Rows and cards around this are often links; keep the click here.
          event.preventDefault();
          event.stopPropagation();
          setOpen((value) => !value);
        }}
        title="Rejection notes"
        type="button"
      >
        <Icon className="h-3.5 w-3.5">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <path d="M14 2v6h6" />
          <path d="M8 13h8" />
          <path d="M8 17h5" />
        </Icon>
      </button>
      {open ? (
        <div
          className={`absolute top-full z-20 mt-1 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white p-3 text-left shadow-xl ${
            align === "end" ? "right-0" : "left-0"
          }`}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          role="dialog"
        >
          <p className="type-label text-slate-500">Rejected in PandaDoc</p>
          <p className="mt-0.5 text-xs text-slate-600">
            {rejectedBy ? `By ${rejectedBy}` : "By a manager"}
            {when ? ` · ${when}` : ""}
          </p>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-slate-800">
            {trimmed ?? (
              <span className="text-slate-500">No notes were added with the rejection.</span>
            )}
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Edit the contract and re-send it; it goes back through approval.
          </p>
        </div>
      ) : null}
    </span>
  );
}
