// The event's planned menu: meals with a time, and under each the catering
// items a coordinator toggled on from the PandaDoc catalog. Built on the
// admin event page before any contract exists and shown (names only, no
// prices) on the client portal. Stored as JSON on events.meal_plan.

export type MealPlanItem = {
  // PandaDoc catalog item id.
  catalogItemId: string;
  // Name, description, category and price as the catalog had them at the
  // last save, so the portal never has to call PandaDoc to show the menu.
  name: string;
  description: string;
  category: string;
  price: number;
  quantity: number;
};

export type MealPlanMeal = {
  id: string;
  name: string;
  // 24-hour "HH:MM", or "" when no time is set yet.
  time: string;
  items: MealPlanItem[];
};

export type MealPlan = MealPlanMeal[];

export const MEAL_NAME_SUGGESTIONS = [
  "Breakfast",
  "Morning break",
  "Lunch",
  "Afternoon break",
  "Reception",
  "Dinner",
];

export const MAX_MEALS = 12;
export const MAX_ITEMS_PER_MEAL = 60;
export const MAX_ITEM_QUANTITY = 9999;
const MAX_NAME_LENGTH = 80;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function normalizeMealTime(value: unknown): string {
  const match =
    typeof value === "string" ? /^(\d{1,2}):(\d{2})/.exec(value.trim()) : null;
  if (!match) return "";
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return "";
  return `${String(hours).padStart(2, "0")}:${match[2]}`;
}

function normalizeQuantity(value: unknown): number {
  const quantity = Math.floor(Number(value));
  if (!Number.isFinite(quantity) || quantity < 1) return 1;
  return Math.min(quantity, MAX_ITEM_QUANTITY);
}

// Turns whatever is stored (or posted) into a well-formed plan: bad entries
// are dropped, an item appears once per meal, and the limits above hold. A
// missing column or a non-array reads as an empty plan.
export function normalizeMealPlan(value: unknown): MealPlan {
  if (!Array.isArray(value)) return [];

  const meals: MealPlan = [];
  const seenMealIds = new Set<string>();

  for (const raw of value) {
    if (!raw || typeof raw !== "object" || meals.length >= MAX_MEALS) continue;
    const meal = raw as Record<string, unknown>;
    const id = text(meal.id, 64);
    if (!id || seenMealIds.has(id)) continue;
    seenMealIds.add(id);

    const items: MealPlanItem[] = [];
    const seenItemIds = new Set<string>();
    for (const rawItem of Array.isArray(meal.items) ? meal.items : []) {
      if (!rawItem || typeof rawItem !== "object") continue;
      if (items.length >= MAX_ITEMS_PER_MEAL) break;
      const item = rawItem as Record<string, unknown>;
      const catalogItemId = text(item.catalogItemId, 64);
      const name = text(item.name, 200);
      if (!catalogItemId || !name || seenItemIds.has(catalogItemId)) continue;
      seenItemIds.add(catalogItemId);
      const price = Number(item.price);
      items.push({
        catalogItemId,
        name,
        description: text(item.description, 2000),
        category: text(item.category, 120),
        price: Number.isFinite(price) && price > 0 ? price : 0,
        quantity: normalizeQuantity(item.quantity),
      });
    }

    meals.push({
      id,
      name: text(meal.name, MAX_NAME_LENGTH),
      time: normalizeMealTime(meal.time),
      items,
    });
  }

  return meals;
}

// "08:00" -> "8:00 AM"; "" stays "".
export function formatMealTime(time: string): string {
  const normalized = normalizeMealTime(time);
  if (!normalized) return "";
  const [hours, minutes] = normalized.split(":").map(Number);
  const suffix = hours < 12 ? "AM" : "PM";
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

// Meals in time order for display; meals with no time keep their place at
// the end, in the order they were added.
export function sortMealsByTime(plan: MealPlan): MealPlan {
  return plan
    .map((meal, index) => ({ meal, index }))
    .sort((a, b) => {
      if (a.meal.time && b.meal.time) {
        return a.meal.time.localeCompare(b.meal.time) || a.index - b.index;
      }
      if (a.meal.time) return -1;
      if (b.meal.time) return 1;
      return a.index - b.index;
    })
    .map(({ meal }) => meal);
}

export function mealTotal(meal: MealPlanMeal): number {
  return meal.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

export function mealPlanTotal(plan: MealPlan): number {
  return plan.reduce((sum, meal) => sum + mealTotal(meal), 0);
}

type CatalogEntry = {
  id: string;
  name: string;
  description: string;
  category: string;
  price: number;
};

// Before a save: every item's name, description, category and price are
// taken from the catalog, never from what the browser posted. An item the
// catalog no longer lists (or that isn't catering) is kept only if it was
// already saved on this event, with its saved details; otherwise dropped.
// `catalog` is null when PandaDoc couldn't be read: then only already-saved
// items survive, unchanged apart from quantity.
export function reconcileMealPlan(
  posted: MealPlan,
  saved: MealPlan,
  catalog: CatalogEntry[] | null,
): MealPlan {
  const catalogById = new Map((catalog ?? []).map((entry) => [entry.id, entry]));
  const savedById = new Map(
    saved.flatMap((meal) => meal.items).map((item) => [item.catalogItemId, item]),
  );

  return posted.map((meal) => ({
    ...meal,
    items: meal.items.flatMap((item) => {
      const entry = catalogById.get(item.catalogItemId);
      if (entry) {
        return [
          {
            catalogItemId: entry.id,
            name: entry.name,
            description: entry.description,
            category: entry.category,
            price: entry.price,
            quantity: item.quantity,
          },
        ];
      }
      const previous = savedById.get(item.catalogItemId);
      return previous ? [{ ...previous, quantity: item.quantity }] : [];
    }),
  }));
}
