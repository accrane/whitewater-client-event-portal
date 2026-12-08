"use client";

import { useEffect, useState, useTransition } from "react";

import { buttonClasses } from "@/components/ui/button";
import {
  CALENDAR_DATE_KIND_LABELS,
  formatCalendarDateRange,
  type CalendarDate,
  type CalendarDateKind,
} from "@/lib/admin/calendar-date-rules";

import {
  deleteCalendarDateAction,
  saveCalendarDateAction,
} from "./actions";

// Festival and blackout dates on the Events Calendar: the add button, the
// band each one draws across its days, and the add/edit dialog. Saving
// refreshes the page from the server action.

const KIND_STYLES: Record<CalendarDateKind, string> = {
  blackout: "border-rose-300 bg-rose-50 text-rose-900 hover:bg-rose-100",
  notice: "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100",
};

export function AddCalendarDateButton({ available }: { available: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className={buttonClasses("secondary", "sm")}
        disabled={!available}
        onClick={() => setOpen(true)}
        title={
          available
            ? "Mark a festival, blackout date or other big day that isn't a client event"
            : "Festival and blackout dates aren't set up yet (the database change hasn't been applied)."
        }
        type="button"
      >
        Add festival or blackout date
      </button>
      {open ? <CalendarDateDialog date={null} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

// The strip a calendar date draws in one day cell. Clicking it edits it.
export function CalendarDateBand({ date }: { date: CalendarDate }) {
  const [open, setOpen] = useState(false);
  const range = formatCalendarDateRange(date.startDate, date.endDate);
  return (
    <>
      <button
        className={`flex w-full items-center gap-1 rounded border px-1.5 py-0.5 text-left text-[11px] font-semibold transition ${KIND_STYLES[date.kind]}`}
        onClick={() => setOpen(true)}
        title={`${date.title} (${range}). ${CALENDAR_DATE_KIND_LABELS[date.kind]}.${date.notes ? ` ${date.notes}` : ""}`}
        type="button"
      >
        {date.kind === "blackout" ? <BlockIcon /> : <FlagIcon />}
        <span className="truncate">{date.title}</span>
      </button>
      {open ? <CalendarDateDialog date={date} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

// A compact list of calendar dates (Columns view), each one editable.
export function CalendarDateList({ dates }: { dates: CalendarDate[] }) {
  const [editing, setEditing] = useState<CalendarDate | null>(null);
  if (dates.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-semibold text-slate-500">Festival and blackout dates:</span>
      {dates.map((date) => (
        <button
          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-semibold transition ${KIND_STYLES[date.kind]}`}
          key={date.id}
          onClick={() => setEditing(date)}
          title={CALENDAR_DATE_KIND_LABELS[date.kind]}
          type="button"
        >
          {date.kind === "blackout" ? <BlockIcon /> : <FlagIcon />}
          {date.title}
          <span className="font-normal opacity-80">
            {formatCalendarDateRange(date.startDate, date.endDate, new Date().getFullYear())}
          </span>
        </button>
      ))}
      {editing ? <CalendarDateDialog date={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function CalendarDateDialog({
  date,
  onClose,
}: {
  date: CalendarDate | null;
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    title: date?.title ?? "",
    kind: (date?.kind ?? "blackout") as CalendarDateKind,
    startDate: date?.startDate ?? "",
    endDate: date?.endDate ?? "",
    notes: date?.notes ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, pending]);

  const save = () =>
    startTransition(async () => {
      setError(null);
      const result = await saveCalendarDateAction({ id: date?.id ?? null, ...form });
      if (result.ok) onClose();
      else setError(result.error);
    });

  const remove = () =>
    startTransition(async () => {
      setError(null);
      const result = await deleteCalendarDateAction(date!.id);
      if (result.ok) onClose();
      else setError(result.error);
    });

  const input =
    "mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900 disabled:bg-slate-50";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        aria-label="Close"
        className="absolute inset-0 bg-slate-950/40"
        disabled={pending}
        onClick={onClose}
        type="button"
      />
      <form
        aria-labelledby="calendar-date-title"
        aria-modal="true"
        className="relative w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        role="dialog"
      >
        <h2 className="text-lg font-semibold text-slate-950" id="calendar-date-title">
          {date ? "Edit festival or blackout date" : "Add festival or blackout date"}
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Marks days on the Events Calendar and the Room Calendar so everyone
          sees them before booking. It isn&apos;t a client event: no
          opportunity, no emails.
        </p>

        <label className="mt-4 block">
          <span className="text-xs font-semibold text-slate-600">Name</span>
          <input
            autoFocus
            className={input}
            disabled={pending}
            maxLength={120}
            onChange={(event) => setForm((f) => ({ ...f, title: event.target.value }))}
            placeholder="Tuck Fest"
            value={form.title}
          />
        </label>

        <fieldset className="mt-3">
          <legend className="text-xs font-semibold text-slate-600">Type</legend>
          <div className="mt-1 grid gap-1.5">
            {(["blackout", "notice"] as const).map((kind) => (
              <label
                className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm ${
                  form.kind === kind ? KIND_STYLES[kind] : "border-slate-200 text-slate-700"
                }`}
                key={kind}
              >
                <input
                  checked={form.kind === kind}
                  disabled={pending}
                  name="kind"
                  onChange={() => setForm((f) => ({ ...f, kind }))}
                  type="radio"
                />
                {CALENDAR_DATE_KIND_LABELS[kind]}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">First day</span>
            <input
              className={input}
              disabled={pending}
              onChange={(event) => {
                const startDate = event.target.value;
                setForm((f) => ({
                  ...f,
                  startDate,
                  // Keep the end on or after the start.
                  endDate: !f.endDate || f.endDate < startDate ? startDate : f.endDate,
                }));
              }}
              type="date"
              value={form.startDate}
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Last day</span>
            <input
              className={input}
              disabled={pending}
              min={form.startDate || undefined}
              onChange={(event) => setForm((f) => ({ ...f, endDate: event.target.value }))}
              type="date"
              value={form.endDate}
            />
          </label>
        </div>

        <label className="mt-3 block">
          <span className="text-xs font-semibold text-slate-600">Notes (optional)</span>
          <textarea
            className={`${input} min-h-16`}
            disabled={pending}
            maxLength={2000}
            onChange={(event) => setForm((f) => ({ ...f, notes: event.target.value }))}
            placeholder="Whole site busy; parking lots closed to groups."
            value={form.notes}
          />
        </label>

        {date?.createdBy ? (
          <p className="mt-2 text-xs text-slate-500">Added by {date.createdBy}</p>
        ) : null}

        {error ? (
          <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        ) : null}

        <div className="mt-5 flex items-center gap-2">
          {date ? (
            confirmDelete ? (
              <span className="flex items-center gap-2 text-sm text-slate-700">
                Delete it?
                <button
                  className={buttonClasses("destructive", "sm")}
                  disabled={pending}
                  onClick={remove}
                  type="button"
                >
                  Delete
                </button>
                <button
                  className={buttonClasses("ghost", "sm")}
                  disabled={pending}
                  onClick={() => setConfirmDelete(false)}
                  type="button"
                >
                  Keep
                </button>
              </span>
            ) : (
              <button
                className="text-sm font-semibold text-rose-700 hover:text-rose-900"
                disabled={pending}
                onClick={() => setConfirmDelete(true)}
                type="button"
              >
                Delete
              </button>
            )
          ) : null}
          <div className="ml-auto flex gap-2">
            <button
              className={buttonClasses("ghost")}
              disabled={pending}
              onClick={onClose}
              type="button"
            >
              Cancel
            </button>
            <button className={buttonClasses("primary")} disabled={pending} type="submit">
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

function BlockIcon() {
  return (
    <svg aria-label="Blackout" className="h-3 w-3 shrink-0" fill="none" role="img" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="9" />
      <path d="M5.6 5.6l12.8 12.8" strokeLinecap="round" />
    </svg>
  );
}

function FlagIcon() {
  return (
    <svg aria-label="Heads-up" className="h-3 w-3 shrink-0" fill="none" role="img" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} viewBox="0 0 24 24">
      <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
    </svg>
  );
}
