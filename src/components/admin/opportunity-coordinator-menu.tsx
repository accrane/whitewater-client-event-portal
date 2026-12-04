"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { PanelHeading } from "@/components/admin/opportunity-stage-menu";
import { buttonClasses } from "@/components/ui/button";

// Assigning a coordinator from a pipeline card, two ways in: the
// coordinator tab above the card (it shows a pencil so it reads as a
// button) and "Change coordinator" in the card's Actions menu. Both open
// CoordinatorPickPanel: pick someone, confirm (the new coordinator gets an
// email), and saving writes the opportunity and the contact in GHL. The
// board shows the new name as soon as GHL accepts it (onAssigned).

export type AssignableCoordinator = { id: string; name: string; color: string };

export function OpportunityCoordinatorMenu({
  opportunityId,
  contactId,
  currentId,
  coordinators,
  className,
  style,
  children,
  onAssigned,
}: {
  opportunityId: string;
  contactId: string | null;
  currentId: string | null;
  coordinators: AssignableCoordinator[];
  // The tab's own look, so the button is the tab.
  className: string;
  style?: CSSProperties;
  children: ReactNode;
  onAssigned: (coordinator: AssignableCoordinator) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const action = currentId ? "Change coordinator" : "Assign a coordinator";
  return (
    <div className="relative max-w-[75%] self-start" ref={rootRef}>
      <button
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${action} (now ${currentId ? "assigned" : "unassigned"})`}
        className={`${className} flex w-full cursor-pointer items-center gap-1 text-left transition hover:brightness-95`}
        onClick={() => setOpen((value) => !value)}
        style={style}
        title={`${action}: click the name`}
        type="button"
      >
        <span className="min-w-0 truncate">{children}</span>
        <PencilIcon />
      </button>
      {open ? (
        <div
          aria-label={action}
          className="absolute left-0 z-20 mt-1 w-64 rounded-lg border border-slate-200 bg-white p-2 shadow-xl"
          role="dialog"
        >
          <CoordinatorPickPanel
            contactId={contactId}
            coordinators={coordinators}
            currentId={currentId}
            onAssigned={(coordinator) => {
              setOpen(false);
              onAssigned(coordinator);
            }}
            opportunityId={opportunityId}
          />
        </div>
      ) : null}
    </div>
  );
}

export function CoordinatorPickPanel({
  opportunityId,
  contactId,
  currentId,
  coordinators,
  onAssigned,
  onBack,
}: {
  opportunityId: string;
  contactId: string | null;
  currentId: string | null;
  coordinators: AssignableCoordinator[];
  onAssigned: (coordinator: AssignableCoordinator) => void;
  // Back to the Actions list; the tab's popover has none.
  onBack?: () => void;
}) {
  const [target, setTarget] = useState<AssignableCoordinator | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const assign = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/ghl/opportunities/${encodeURIComponent(opportunityId)}/coordinator`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ghlUserId: target.id,
            contactId: contactId ?? undefined,
          }),
        },
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Unable to assign the coordinator");
      onAssigned(target);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to assign the coordinator");
    } finally {
      setBusy(false);
    }
  };

  if (target) {
    return (
      <div className="p-1">
        <p className="text-xs font-semibold text-slate-800">Assign to {target.name}?</p>
        <p className="mt-0.5 text-xs text-slate-500">
          Updates the opportunity and the contact in GoHighLevel, and emails{" "}
          {target.name} about the assignment.
        </p>
        {error ? <p className="mt-1 text-xs text-red-700">{error}</p> : null}
        <div className="mt-2 flex justify-end gap-2">
          <button
            className={buttonClasses("ghost", "sm")}
            disabled={busy}
            onClick={() => {
              setTarget(null);
              setError(null);
            }}
            type="button"
          >
            Back
          </button>
          <button
            autoFocus
            className={buttonClasses("primary", "sm")}
            disabled={busy}
            onClick={() => void assign()}
            type="button"
          >
            {busy ? "Assigning…" : "Assign"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <PanelHeading onBack={onBack}>
        {currentId ? "Change coordinator" : "Assign coordinator"}
      </PanelHeading>
      {coordinators.length === 0 ? (
        <p className="px-2 py-1.5 text-sm text-slate-500">
          No coordinators found in GoHighLevel.
        </p>
      ) : (
        <ul className="max-h-72 overflow-y-auto">
          {coordinators.map((coordinator) => {
            const current = coordinator.id === currentId;
            return (
              <li key={coordinator.id}>
                <button
                  aria-current={current ? "true" : undefined}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-slate-800 hover:bg-slate-100 disabled:cursor-default disabled:hover:bg-transparent"
                  disabled={current}
                  onClick={() => setTarget(coordinator)}
                  type="button"
                >
                  <span
                    aria-hidden
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: coordinator.color }}
                  />
                  <span className="min-w-0 flex-1 truncate">{coordinator.name}</span>
                  {current ? <span className="text-xs text-slate-500">Current</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function PencilIcon() {
  return (
    <svg
      aria-hidden
      className="shrink-0 opacity-80"
      fill="none"
      height={10}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2.5"
      viewBox="0 0 24 24"
      width={10}
    >
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}
