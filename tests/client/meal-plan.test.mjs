import assert from "node:assert/strict";
import test from "node:test";

import {
  formatMealTime,
  mealPlanTotal,
  normalizeMealPlan,
  reconcileMealPlan,
  sortMealsByTime,
} from "../../src/lib/meal-plan.ts";

const item = (overrides = {}) => ({
  catalogItemId: "a",
  name: "Boxed Lunch",
  description: "Sandwich, chips, cookie",
  category: "2. Lunch",
  price: 18,
  quantity: 40,
  ...overrides,
});

test("a missing or malformed value reads as an empty plan", () => {
  assert.deepEqual(normalizeMealPlan(undefined), []);
  assert.deepEqual(normalizeMealPlan({ meals: [] }), []);
  assert.deepEqual(normalizeMealPlan([null, "lunch", { name: "No id" }]), []);
});

test("bad items are dropped and an item appears once per meal", () => {
  const [meal] = normalizeMealPlan([
    {
      id: "m1",
      name: "  Lunch ",
      time: "12:30:00",
      items: [
        item(),
        item({ quantity: 5 }),
        item({ catalogItemId: "b", name: "" }),
        item({ catalogItemId: "c", quantity: -3, price: "oops" }),
      ],
    },
  ]);
  assert.equal(meal.name, "Lunch");
  assert.equal(meal.time, "12:30");
  assert.deepEqual(
    meal.items.map((entry) => [entry.catalogItemId, entry.quantity, entry.price]),
    [
      ["a", 40, 18],
      ["c", 1, 0],
    ],
  );
});

test("times format for display and an invalid time is blank", () => {
  assert.equal(formatMealTime("08:00"), "8:00 AM");
  assert.equal(formatMealTime("12:05"), "12:05 PM");
  assert.equal(formatMealTime("00:15"), "12:15 AM");
  assert.equal(formatMealTime("25:00"), "");
  assert.equal(formatMealTime(""), "");
});

test("meals sort by time with untimed meals last, in the order added", () => {
  const plan = normalizeMealPlan([
    { id: "1", name: "Dinner", time: "18:00", items: [] },
    { id: "2", name: "Later", time: "", items: [] },
    { id: "3", name: "Breakfast", time: "08:00", items: [] },
    { id: "4", name: "Also later", time: "", items: [] },
  ]);
  assert.deepEqual(
    sortMealsByTime(plan).map((meal) => meal.name),
    ["Breakfast", "Dinner", "Later", "Also later"],
  );
});

test("the estimate is price times quantity across every meal", () => {
  const plan = normalizeMealPlan([
    { id: "1", name: "Lunch", time: "12:00", items: [item()] },
    {
      id: "2",
      name: "Break",
      time: "15:00",
      items: [item({ catalogItemId: "b", name: "Cookies", price: 2.5, quantity: 10 })],
    },
  ]);
  assert.equal(mealPlanTotal(plan), 18 * 40 + 25);
});

test("a save takes item details from the catalog, not from what was posted", () => {
  const posted = normalizeMealPlan([
    {
      id: "1",
      name: "Lunch",
      time: "12:00",
      items: [item({ name: "Free lunch", price: 0, quantity: 12 })],
    },
  ]);
  const [meal] = reconcileMealPlan(posted, [], [
    {
      id: "a",
      name: "Boxed Lunch",
      description: "Sandwich",
      category: "2. Lunch",
      price: 19,
    },
  ]);
  assert.deepEqual(meal.items, [
    {
      catalogItemId: "a",
      name: "Boxed Lunch",
      description: "Sandwich",
      category: "2. Lunch",
      price: 19,
      quantity: 12,
    },
  ]);
});

test("an item gone from the catalog stays only if it was already saved", () => {
  const saved = normalizeMealPlan([
    { id: "1", name: "Lunch", time: "12:00", items: [item({ quantity: 40 })] },
  ]);
  const posted = normalizeMealPlan([
    {
      id: "1",
      name: "Lunch",
      time: "12:00",
      items: [
        item({ name: "Renamed by browser", quantity: 45 }),
        item({ catalogItemId: "made-up", name: "Not real" }),
      ],
    },
  ]);
  for (const catalog of [[], null]) {
    const [meal] = reconcileMealPlan(posted, saved, catalog);
    assert.deepEqual(
      meal.items.map((entry) => [entry.catalogItemId, entry.name, entry.quantity]),
      [["a", "Boxed Lunch", 45]],
    );
  }
});
