"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { ContactEditDialog, type EditedContact } from "@/components/admin/contact-edit-dialog";
import { NotesDrawer } from "@/components/admin/contact-notes";
import { TasksDrawer } from "@/components/admin/contact-tasks";
import {
  FollowUpPauseButton,
  postFollowUps,
  type FollowUpPauseSummary,
} from "@/components/admin/follow-up-pause-button";
import {
  CoordinatorPickPanel,
  type AssignableCoordinator,
} from "@/components/admin/opportunity-coordinator-menu";
import {
  InquiryModal,
  type InquiryContact,
} from "@/components/admin/opportunity-inquiry-button";
import {
  PanelHeading,
  StageMovePanel,
  type StageMoveTarget,
} from "@/components/admin/opportunity-stage-menu";
import { buttonClasses } from "@/components/ui/button";
import type { OpportunityInquiry } from "@/lib/ghl/inquiry-fields";

// One "Actions" button on each Opportunities card in place of a row of
// unlabelled icons (the team found the icons unclear). Every row says what
// it does. Quick ones (pause, move, change coordinator) open in the same
// pop-up; notes, tasks, the inquiry and Edit contact open their own drawer
// or dialog. Conversations stays a separate button on the card.

type Overlay = "inquiry" | "notes" | "tasks" | "contact";
type View = "list" | "pause" | "move" | "coordinator";

// Drawers report counts the card doesn't show; a stable no-op keeps their
// load effects from re-running.
const ignoreCount = () => {};

export function OpportunityActionsMenu({
  opportunityId,
  opportunityName,
  contact,
  inquiry,
  createdAt,
  inquirySource,
  eventId,
  initialPause,
  currentStageKey,
  stages,
  onMoved,
  coordinators,
  currentCoordinatorId,
  onAssigned,
  onContactSaved,
}: {
  opportunityId: string;
  opportunityName: string | null;
  contact: (InquiryContact & { id: string | null }) | null;
  inquiry: OpportunityInquiry;
  createdAt: string | null;
  inquirySource: "form" | "phone" | "salesforce" | null;
  eventId: string | null;
  initialPause: FollowUpPauseSummary | null;
  currentStageKey: string;
  stages: StageMoveTarget[];
  onMoved: (stageKey: string, warning: string | null) => void;
  // null = this login can't assign coordinators (not a manager).
  coordinators: AssignableCoordinator[] | null;
  currentCoordinatorId: string | null;
  onAssigned: (coordinator: AssignableCoordinator) => void;
  onContactSaved: (contact: EditedContact) => void;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("list");
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [pause, setPause] = useState<FollowUpPauseSummary | null>(initialPause);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const contactId = contact?.id ?? null;

  const close = () => {
    setOpen(false);
    setView("list");
    setReason("");
    setError(null);
  };

  useEffect(() => {
    if (!open) return;
    const reset = () => {
      setOpen(false);
      setView("list");
      setReason("");
      setError(null);
    };
    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) reset();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") reset();
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const openOverlay = (which: Overlay) => {
    close();
    setOverlay(which);
  };

  const followUps = async (action: "pause" | "resume") => {
    if (!contactId) return;
    setBusy(true);
    setError(null);
    try {
      const next = await postFollowUps({
        action,
        contactId,
        contactName: contact?.name ?? null,
        eventId,
        opportunityId,
        reason,
      });
      setPause(next);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update follow-ups");
    } finally {
      setBusy(false);
    }
  };

  const who = contact?.name || "this contact";

  return (
    <div className="flex items-center gap-1.5">
      {/* Paused shows on the card itself, with Resume beside it. Keyed on the
          pause so a pause made from the menu shows here at once. */}
      {contactId && pause ? (
        <FollowUpPauseButton
          compact
          contactId={contactId}
          contactName={contact?.name ?? null}
          eventId={eventId}
          initialPause={pause}
          key={pause.pausedAt}
          onChange={setPause}
          opportunityId={opportunityId}
          showPauseControl={false}
        />
      ) : null}
      <div className="relative" ref={rootRef}>
        <button
          aria-expanded={open}
          aria-haspopup="menu"
          className={`${buttonClasses("secondary", "sm")} gap-1`}
          onClick={() => (open ? close() : setOpen(true))}
          type="button"
        >
          Actions
          <svg
            aria-hidden
            fill="none"
            height={12}
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.5"
            viewBox="0 0 24 24"
            width={12}
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
        {open ? (
          <div
            aria-label="Actions"
            className="absolute right-0 z-20 mt-1 w-80 rounded-lg border border-slate-200 bg-white p-2 shadow-xl"
            role="dialog"
          >
            {view === "list" ? (
              <ul className="space-y-0.5">
                <ActionRow
                  description="What they sent on the website form, or what was taken by phone."
                  label="View inquiry"
                  onClick={() => openOverlay("inquiry")}
                />
                {contactId ? (
                  <>
                    <ActionRow
                      description="Read or add notes on this contact. They're saved in GoHighLevel."
                      label="Notes"
                      onClick={() => openOverlay("notes")}
                    />
                    <ActionRow
                      description="To-dos for this contact, with due dates and who they're assigned to."
                      label="Tasks"
                      onClick={() => openOverlay("tasks")}
                    />
                    <ActionRow
                      description="Fix a mistyped name, email or phone. The event stays linked."
                      label="Edit contact details"
                      onClick={() => openOverlay("contact")}
                    />
                  </>
                ) : null}
                {coordinators ? (
                  <ActionRow
                    description="Hands the deal to someone else and emails them. You can also click the name above the card."
                    label={currentCoordinatorId ? "Change coordinator" : "Assign a coordinator"}
                    onClick={() => setView("coordinator")}
                  />
                ) : null}
                {contactId ? (
                  pause ? (
                    <ActionRow
                      busy={busy}
                      description="Turns GoHighLevel's automatic chase emails and texts back on."
                      label={busy ? "Resuming…" : "Resume follow-ups"}
                      onClick={() => void followUps("resume")}
                    />
                  ) : (
                    <ActionRow
                      description="Stops GoHighLevel's automatic chase emails and texts until someone resumes them. Use it after you've talked to them."
                      label="Pause follow-ups"
                      onClick={() => setView("pause")}
                    />
                  )
                ) : null}
                <ActionRow
                  description="Moves the deal to another pipeline stage. You'll see what that sets off before you confirm."
                  label="Move to stage"
                  onClick={() => setView("move")}
                />
                {eventId ? (
                  <li>
                    <Link
                      className="block rounded-md px-2 py-1.5 hover:bg-slate-100"
                      href={`/admin/events/${eventId}/steps`}
                    >
                      <span className="block text-sm font-medium text-slate-900">
                        Open event steps
                      </span>
                      <span className="block text-xs text-slate-500">
                        The event&apos;s checklist: what&apos;s done and what&apos;s next.
                      </span>
                    </Link>
                  </li>
                ) : null}
                {error ? <li className="px-2 text-xs text-red-700">{error}</li> : null}
              </ul>
            ) : null}

            {view === "pause" ? (
              <div>
                <PanelHeading onBack={() => setView("list")}>Pause follow-ups</PanelHeading>
                <p className="px-1 text-xs text-slate-600">
                  GoHighLevel&apos;s automatic chase messages will skip {who} until
                  someone resumes them. A note is added to the contact.
                </p>
                <input
                  autoFocus
                  className="mt-2 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-800"
                  maxLength={300}
                  onChange={(event) => setReason(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void followUps("pause");
                  }}
                  placeholder="Reason (optional), e.g. spoke by phone"
                  type="text"
                  value={reason}
                />
                {error ? <p className="mt-1 text-xs text-red-700">{error}</p> : null}
                <div className="mt-2 flex justify-end">
                  <button
                    className={buttonClasses("primary", "sm")}
                    disabled={busy}
                    onClick={() => void followUps("pause")}
                    type="button"
                  >
                    {busy ? "Pausing…" : "Pause"}
                  </button>
                </div>
              </div>
            ) : null}

            {view === "move" ? (
              <StageMovePanel
                contactId={contactId}
                currentStageKey={currentStageKey}
                eventId={eventId}
                onBack={() => setView("list")}
                onMoved={(stageKey, warning) => {
                  close();
                  onMoved(stageKey, warning);
                }}
                opportunityId={opportunityId}
                stages={stages}
              />
            ) : null}

            {view === "coordinator" && coordinators ? (
              <CoordinatorPickPanel
                contactId={contactId}
                coordinators={coordinators}
                currentId={currentCoordinatorId}
                onAssigned={(coordinator) => {
                  close();
                  onAssigned(coordinator);
                }}
                onBack={() => setView("list")}
                opportunityId={opportunityId}
              />
            ) : null}
          </div>
        ) : null}
      </div>

      {overlay === "inquiry" ? (
        <InquiryModal
          contact={contact}
          createdAt={createdAt}
          inquiry={inquiry}
          inquirySource={inquirySource}
          onClose={() => setOverlay(null)}
          opportunityName={opportunityName}
        />
      ) : null}
      {overlay === "notes" && contactId ? (
        <NotesDrawer
          contactId={contactId}
          contactName={contact?.name ?? null}
          eventId={eventId ?? undefined}
          onClose={() => setOverlay(null)}
          onNotesChanged={ignoreCount}
        />
      ) : null}
      {overlay === "tasks" && contactId ? (
        <TasksDrawer
          contactId={contactId}
          contactName={contact?.name ?? null}
          eventId={eventId ?? undefined}
          onClose={() => setOverlay(null)}
          onTasksChanged={ignoreCount}
        />
      ) : null}
      {overlay === "contact" && contactId ? (
        <ContactEditDialog
          contactId={contactId}
          eventId={eventId}
          onClose={() => setOverlay(null)}
          onSaved={(saved) => {
            setOverlay(null);
            if (saved) onContactSaved(saved);
          }}
        />
      ) : null}
    </div>
  );
}

function ActionRow({
  label,
  description,
  onClick,
  busy = false,
}: {
  label: ReactNode;
  description: string;
  onClick: () => void;
  busy?: boolean;
}) {
  return (
    <li>
      <button
        className="block w-full rounded-md px-2 py-1.5 text-left hover:bg-slate-100 disabled:opacity-60"
        disabled={busy}
        onClick={onClick}
        type="button"
      >
        <span className="block text-sm font-medium text-slate-900">{label}</span>
        <span className="block text-xs text-slate-500">{description}</span>
      </button>
    </li>
  );
}
