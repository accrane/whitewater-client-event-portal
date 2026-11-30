"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { buttonClasses } from "@/components/ui/button";

// The coordinator tab on a pipeline card is also the way to assign one:
// clicking the name (or "Unassigned") opens a list of coordinators, a pick
// asks for confirmation (the new coordinator gets an email), and saving
// writes the opportunity and the contact in GHL. The board shows the new
// name as soon as GHL accepts it (onAssigned).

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
  const [target, setTarget] = useState<AssignableCoordinator | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const close = () => {
    setOpen(false);
    setTarget(null);
    setError(null);
  };

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
      setTarget(null);
      setError(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setTarget(null);
        setError(null);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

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
      const assigned = target;
      close();
      onAssigned(assigned);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to assign the coordinator");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative max-w-[75%] self-start" ref={rootRef}>
      <button
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`${className} block w-full cursor-pointer text-left transition hover:brightness-95`}
        onClick={() => (open ? close() : setOpen(true))}
        style={style}
        title={currentId ? "Change the coordinator" : "Assign a coordinator"}
        type="button"
      >
        {children}
      </button>
      {open ? (
        <div
          aria-label={currentId ? "Change coordinator" : "Assign coordinator"}
          className="absolute left-0 z-20 mt-1 w-64 rounded-lg border border-slate-200 bg-white p-2 shadow-xl"
          role="dialog"
        >
          {target ? (
            <div className="p-1">
              <p className="text-xs font-semibold text-slate-800">
                Assign to {target.name}?
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Updates the opportunity and the contact in GoHighLevel, and
                emails {target.name} about the assignment.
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
          ) : (
            <>
              <p className="px-2 pb-1 pt-0.5 text-xs font-semibold text-slate-500">
                {currentId ? "Change coordinator" : "Assign coordinator"}
              </p>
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
                          <span className="min-w-0 flex-1 truncate">
                            {coordinator.name}
                          </span>
                          {current ? (
                            <span className="text-xs text-slate-500">Current</span>
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
