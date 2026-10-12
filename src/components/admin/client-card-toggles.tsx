"use client";

import { useState, useTransition } from "react";

import { PORTAL_CARDS, type PortalCardKey } from "@/lib/portal-cards";

type ClientCardTogglesProps = {
  eventId: string;
  hidden: PortalCardKey[];
  saveAction: (eventId: string, hidden: string[]) => Promise<void>;
};

// One Show / Hide switch per card on the client's portal page. Each click
// saves straight away; a failed save puts the switch back.
export function ClientCardToggles({
  eventId,
  hidden: initialHidden,
  saveAction,
}: ClientCardTogglesProps) {
  const [hidden, setHidden] = useState<PortalCardKey[]>(initialHidden);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function setVisible(key: PortalCardKey, visible: boolean) {
    const previous = hidden;
    const next = visible
      ? hidden.filter((item) => item !== key)
      : hidden.includes(key)
        ? hidden
        : [...hidden, key];

    if (next === previous) return;

    setHidden(next);
    setError(null);
    startTransition(async () => {
      try {
        await saveAction(eventId, next);
      } catch {
        setHidden(previous);
        setError("That change didn't save. Try again.");
      }
    });
  }

  return (
    <div>
      <ul className="divide-y divide-slate-200">
        {PORTAL_CARDS.map((card) => {
          const visible = !hidden.includes(card.key);

          return (
            <li
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5"
              key={card.key}
            >
              <span
                className={`text-sm font-medium ${visible ? "text-slate-800" : "text-slate-400"}`}
              >
                {card.label}
              </span>
              <div
                aria-label={`${card.label} on the client portal`}
                className="inline-flex rounded-full border border-slate-200 bg-slate-100 p-0.5"
                role="radiogroup"
              >
                <ToggleOption
                  activeClassName="bg-emerald-600 text-white shadow-sm"
                  checked={visible}
                  label="Show"
                  onSelect={() => setVisible(card.key, true)}
                />
                <ToggleOption
                  activeClassName="bg-slate-700 text-white shadow-sm"
                  checked={!visible}
                  label="Hide"
                  onSelect={() => setVisible(card.key, false)}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <p aria-live="polite" className="mt-2 min-h-4 text-xs text-slate-500">
        {error ? (
          <span className="text-red-700">{error}</span>
        ) : pending ? (
          "Saving…"
        ) : null}
      </p>
    </div>
  );
}

function ToggleOption({
  activeClassName,
  checked,
  label,
  onSelect,
}: {
  activeClassName: string;
  checked: boolean;
  label: string;
  onSelect: () => void;
}) {
  return (
    <button
      aria-checked={checked}
      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
        checked ? activeClassName : "text-slate-500 hover:text-slate-800"
      }`}
      onClick={onSelect}
      role="radio"
      type="button"
    >
      {label}
    </button>
  );
}
