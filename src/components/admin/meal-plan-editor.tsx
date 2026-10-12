"use client";

import { useMemo, useState, useTransition } from "react";

import { buttonClasses } from "@/components/ui/button";
import type {
  MealCatalogResult,
  SaveMealPlanResult,
} from "@/lib/admin/meal-plan";
import {
  MAX_ITEM_QUANTITY,
  MAX_ITEMS_PER_MEAL,
  MAX_MEALS,
  MEAL_NAME_SUGGESTIONS,
  mealPlanTotal,
  mealTotal,
  type MealPlan,
  type MealPlanItem,
  type MealPlanMeal,
} from "@/lib/meal-plan";
import type { PandaDocCatalogItem } from "@/lib/pandadoc/catalog";

type MealPlanEditorProps = {
  eventId: string;
  plan: MealPlan;
  // Guest count from the event summary: the starting quantity for an item.
  defaultQuantity: number | null;
  loadCatalogAction: () => Promise<MealCatalogResult>;
  saveAction: (eventId: string, plan: MealPlan) => Promise<SaveMealPlanResult>;
};

type CatalogState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; items: PandaDocCatalogItem[] }
  | { status: "error"; message: string };

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800";

const ALL_CATEGORIES = "__all__";

// Builds the event's menu: meals with a time, and under each the PandaDoc
// catering items switched on for it. Nothing is stored until Save menu.
export function MealPlanEditor({
  eventId,
  plan: initialPlan,
  defaultQuantity,
  loadCatalogAction,
  saveAction,
}: MealPlanEditorProps) {
  const [plan, setPlan] = useState<MealPlan>(initialPlan);
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(initialPlan));
  const [catalog, setCatalog] = useState<CatalogState>({ status: "idle" });
  const [pickerMealId, setPickerMealId] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    tone: "ok" | "warn" | "error";
    text: string;
  } | null>(null);
  const [saving, startSaving] = useTransition();

  const dirty = JSON.stringify(plan) !== savedJson;
  const startingQuantity =
    defaultQuantity && defaultQuantity > 0
      ? Math.min(defaultQuantity, MAX_ITEM_QUANTITY)
      : 1;

  function updateMeal(mealId: string, change: (meal: MealPlanMeal) => MealPlanMeal) {
    setPlan((current) =>
      current.map((meal) => (meal.id === mealId ? change(meal) : meal)),
    );
    setMessage(null);
  }

  function addMeal() {
    const used = new Set(plan.map((meal) => meal.name));
    const name = MEAL_NAME_SUGGESTIONS.find((option) => !used.has(option)) ?? "";
    const id = crypto.randomUUID();
    setPlan((current) => [...current, { id, name, time: "", items: [] }]);
    setMessage(null);
  }

  function removeMeal(meal: MealPlanMeal) {
    if (
      meal.items.length > 0 &&
      !confirm(
        `Remove ${meal.name || "this meal"} and its ${meal.items.length} item${meal.items.length === 1 ? "" : "s"}?`,
      )
    ) {
      return;
    }
    setPlan((current) => current.filter((entry) => entry.id !== meal.id));
    if (pickerMealId === meal.id) setPickerMealId(null);
    setMessage(null);
  }

  function toggleItem(mealId: string, entry: PandaDocCatalogItem, on: boolean) {
    updateMeal(mealId, (meal) => {
      const has = meal.items.some((item) => item.catalogItemId === entry.id);
      if (on === has) return meal;
      if (!on) {
        return {
          ...meal,
          items: meal.items.filter((item) => item.catalogItemId !== entry.id),
        };
      }
      if (meal.items.length >= MAX_ITEMS_PER_MEAL) return meal;
      const item: MealPlanItem = {
        catalogItemId: entry.id,
        name: entry.name,
        description: entry.description,
        category: entry.category,
        price: entry.price,
        quantity: startingQuantity,
      };
      return { ...meal, items: [...meal.items, item] };
    });
  }

  function openPicker(mealId: string) {
    setPickerMealId((current) => (current === mealId ? null : mealId));
    if (catalog.status === "idle" || catalog.status === "error") {
      setCatalog({ status: "loading" });
      loadCatalogAction()
        .then((result) =>
          setCatalog(
            result.ok
              ? { status: "ready", items: result.items }
              : { status: "error", message: result.error },
          ),
        )
        .catch(() =>
          setCatalog({
            status: "error",
            message: "The catering list didn't load. Try again.",
          }),
        );
    }
  }

  function save() {
    setMessage(null);
    startSaving(async () => {
      try {
        const result = await saveAction(eventId, plan);
        if (!result.ok) {
          setMessage({ tone: "error", text: result.error });
          return;
        }
        setPlan(result.plan);
        setSavedJson(JSON.stringify(result.plan));
        setMessage(
          result.warning
            ? { tone: "warn", text: result.warning }
            : { tone: "ok", text: "Menu saved." },
        );
      } catch {
        setMessage({
          tone: "error",
          text: "The menu didn't save. Check your connection and try again.",
        });
      }
    });
  }

  const total = mealPlanTotal(plan);

  return (
    <div>
      <datalist id="meal-name-suggestions">
        {MEAL_NAME_SUGGESTIONS.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {plan.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-700">
          No meals yet. Add a meal, give it a time, then switch on the catering
          items for it.
        </p>
      ) : (
        <ul className="space-y-4">
          {plan.map((meal) => (
            <li
              className="rounded-lg border border-slate-200 bg-slate-50/60 p-4"
              key={meal.id}
            >
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9.5rem_auto] sm:items-end">
                <label className="block">
                  <span className="type-label text-slate-500">Meal</span>
                  <input
                    className={`mt-1 ${inputClass}`}
                    list="meal-name-suggestions"
                    maxLength={80}
                    onChange={(event) =>
                      updateMeal(meal.id, (current) => ({
                        ...current,
                        name: event.target.value,
                      }))
                    }
                    placeholder="Breakfast, Lunch, Reception…"
                    type="text"
                    value={meal.name}
                  />
                </label>
                <label className="block">
                  <span className="type-label text-slate-500">Time</span>
                  <input
                    className={`mt-1 ${inputClass}`}
                    onChange={(event) =>
                      updateMeal(meal.id, (current) => ({
                        ...current,
                        time: event.target.value,
                      }))
                    }
                    type="time"
                    value={meal.time}
                  />
                </label>
                <button
                  className={buttonClasses("ghost", "sm")}
                  onClick={() => removeMeal(meal)}
                  type="button"
                >
                  Remove meal
                </button>
              </div>

              {meal.items.length > 0 ? (
                <ul className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                  {meal.items.map((item) => (
                    <li
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2"
                      key={item.catalogItemId}
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-slate-800">
                          {item.name}
                        </span>
                        <span className="block text-xs text-slate-500">
                          {item.category}
                          {" · "}
                          {currency.format(item.price)} each
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <label className="flex items-center gap-1.5 text-xs text-slate-500">
                          Qty
                          <input
                            aria-label={`Quantity of ${item.name}`}
                            className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm text-slate-800"
                            max={MAX_ITEM_QUANTITY}
                            min={1}
                            onChange={(event) => {
                              const quantity = Math.min(
                                Math.max(
                                  Math.floor(Number(event.target.value)) || 1,
                                  1,
                                ),
                                MAX_ITEM_QUANTITY,
                              );
                              updateMeal(meal.id, (current) => ({
                                ...current,
                                items: current.items.map((entry) =>
                                  entry.catalogItemId === item.catalogItemId
                                    ? { ...entry, quantity }
                                    : entry,
                                ),
                              }));
                            }}
                            step={1}
                            type="number"
                            value={item.quantity}
                          />
                        </label>
                        <span className="w-20 text-right text-sm text-slate-700">
                          {currency.format(item.price * item.quantity)}
                        </span>
                        <button
                          aria-label={`Remove ${item.name}`}
                          className="rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900"
                          onClick={() =>
                            updateMeal(meal.id, (current) => ({
                              ...current,
                              items: current.items.filter(
                                (entry) =>
                                  entry.catalogItemId !== item.catalogItemId,
                              ),
                            }))
                          }
                          type="button"
                        >
                          <svg
                            aria-hidden="true"
                            className="h-4 w-4"
                            fill="none"
                            stroke="currentColor"
                            strokeLinecap="round"
                            strokeWidth="2"
                            viewBox="0 0 24 24"
                          >
                            <path d="M6 6l12 12M18 6 6 18" />
                          </svg>
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-slate-500">
                  No items picked for this meal yet.
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <button
                  className={buttonClasses("secondary", "sm")}
                  onClick={() => openPicker(meal.id)}
                  type="button"
                >
                  {pickerMealId === meal.id
                    ? "Close catering list"
                    : "Pick from the catering list"}
                </button>
                {meal.items.length > 0 ? (
                  <span className="text-sm text-slate-600">
                    Meal estimate{" "}
                    <span className="font-semibold text-slate-900">
                      {currency.format(mealTotal(meal))}
                    </span>
                  </span>
                ) : null}
              </div>

              {pickerMealId === meal.id ? (
                <CateringPicker
                  catalog={catalog}
                  onToggle={(entry, on) => toggleItem(meal.id, entry, on)}
                  selectedIds={meal.items.map((item) => item.catalogItemId)}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <button
          className={buttonClasses("secondary")}
          disabled={plan.length >= MAX_MEALS}
          onClick={addMeal}
          type="button"
        >
          + Add meal
        </button>
        <div className="flex flex-wrap items-center gap-3">
          {plan.length > 0 ? (
            <span className="text-sm text-slate-600">
              Menu estimate{" "}
              <span className="font-semibold text-slate-900">
                {currency.format(total)}
              </span>
            </span>
          ) : null}
          {dirty ? (
            <span className="text-xs font-medium text-amber-700">
              Unsaved changes
            </span>
          ) : null}
          <button
            className={buttonClasses("primary")}
            disabled={!dirty || saving}
            onClick={save}
            type="button"
          >
            {saving ? "Saving…" : "Save menu"}
          </button>
        </div>
      </div>

      <p
        aria-live="polite"
        className={`mt-2 min-h-5 text-sm ${
          message?.tone === "error"
            ? "text-red-700"
            : message?.tone === "warn"
              ? "text-amber-800"
              : "text-emerald-700"
        }`}
      >
        {message?.text}
      </p>
    </div>
  );
}

function CateringPicker({
  catalog,
  onToggle,
  selectedIds,
}: {
  catalog: CatalogState;
  onToggle: (item: PandaDocCatalogItem, on: boolean) => void;
  selectedIds: string[];
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(ALL_CATEGORIES);

  const items = useMemo(
    () => (catalog.status === "ready" ? catalog.items : []),
    [catalog],
  );
  const categories = useMemo(
    () => [...new Set(items.map((item) => item.category))],
    [items],
  );

  if (catalog.status === "loading" || catalog.status === "idle") {
    return (
      <p className="mt-3 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-500">
        Loading the catering list from PandaDoc…
      </p>
    );
  }

  if (catalog.status === "error") {
    return (
      <p className="mt-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Couldn&apos;t load the catering list from PandaDoc: {catalog.message}{" "}
        Close and reopen the list to try again.
      </p>
    );
  }

  // Every word typed must appear somewhere in the item, in any order — the
  // same rule as the contract form's catalog search.
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = items.filter((item) => {
    if (category !== ALL_CATEGORIES && item.category !== category) return false;
    const haystack =
      `${item.name} ${item.description} ${item.category} ${item.sku ?? ""}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });

  return (
    <div className="mt-3 rounded-lg border border-slate-300 bg-white p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_220px]">
        <input
          aria-label="Search the catering list"
          className={inputClass}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search the catering list…"
          value={query}
        />
        <select
          aria-label="Catering category"
          className={inputClass}
          onChange={(event) => setCategory(event.target.value)}
          value={category}
        >
          <option value={ALL_CATEGORIES}>All catering</option>
          {categories.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>

      <ul className="mt-2 max-h-80 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200">
        {matches.map((item) => {
          const on = selectedIds.includes(item.id);
          return (
            <li
              className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 px-3 py-2 ${on ? "bg-emerald-50/60" : ""}`}
              key={item.id}
            >
              <span className="min-w-0 text-sm">
                <span className="block font-medium text-slate-800">
                  {item.name}
                </span>
                <span className="block text-xs text-slate-500">
                  {item.category}
                  {" · "}
                  {currency.format(item.price)}
                </span>
                {item.description ? (
                  <span className="mt-0.5 block text-xs leading-5 text-slate-500">
                    {item.description}
                  </span>
                ) : null}
              </span>
              <button
                aria-checked={on}
                aria-label={`${item.name} on this meal`}
                className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                  on ? "bg-emerald-600" : "bg-slate-300"
                }`}
                onClick={() => onToggle(item, !on)}
                role="switch"
                type="button"
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                    on ? "translate-x-[1.375rem]" : "translate-x-0.5"
                  }`}
                />
              </button>
            </li>
          );
        })}
        {matches.length === 0 ? (
          <li className="px-3 py-4 text-sm text-slate-500">
            Nothing in the catering list matches that.
          </li>
        ) : null}
      </ul>
      <p className="mt-2 text-xs text-slate-500">
        Items and prices come from the PandaDoc catalog. Switch an item on to
        add it to this meal.
      </p>
    </div>
  );
}
