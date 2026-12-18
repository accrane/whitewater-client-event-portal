import "server-only";

import { isFoodCatalogCategory } from "@/lib/contracts/shared";
import {
  normalizeMealPlan,
  reconcileMealPlan,
  type MealPlan,
} from "@/lib/meal-plan";
import {
  listPandaDocCatalogItems,
  type PandaDocCatalogItem,
} from "@/lib/pandadoc/catalog";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";

export type MealCatalogResult =
  | { ok: true; items: PandaDocCatalogItem[] }
  | { ok: false; error: string };

// The catering part of the PandaDoc catalog: the same items, by the same
// category rule, as the contract form's Food & Beverage picker. Read through
// the catalog's own short cache, so prices follow PandaDoc within minutes.
export async function listMealCatalogItems(): Promise<MealCatalogResult> {
  const result = await listPandaDocCatalogItems();
  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  return {
    ok: true,
    items: result.data.filter((item) => isFoodCatalogCategory(item.category)),
  };
}

export type SaveMealPlanResult =
  | { ok: true; plan: MealPlan; warning: string | null }
  | { ok: false; error: string };

// Saves the event's menu. Item names and prices come from the catalog, not
// the browser (see reconcileMealPlan). If PandaDoc can't be read, times,
// meal names and quantities still save and newly added items are held back.
export async function saveEventMealPlan(
  eventId: string,
  posted: unknown,
): Promise<SaveMealPlanResult> {
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase
    .from("events")
    .select("*")
    .eq("id", eventId)
    .maybeSingle();

  if (error) {
    return { ok: false, error: `Unable to load the event: ${error.message}` };
  }
  if (!data) {
    return { ok: false, error: "This event no longer exists." };
  }

  const saved = normalizeMealPlan(
    (data as { meal_plan?: unknown }).meal_plan ?? null,
  );
  const wanted = normalizeMealPlan(posted);
  const catalog = await listMealCatalogItems();
  const plan = reconcileMealPlan(
    wanted,
    saved,
    catalog.ok ? catalog.items : null,
  );

  const { error: updateError } = await supabase
    .from("events")
    .update({ meal_plan: plan })
    .eq("id", eventId);

  if (updateError) {
    return {
      ok: false,
      error: `Unable to save the menu: ${updateError.message}`,
    };
  }

  const dropped =
    wanted.reduce((sum, meal) => sum + meal.items.length, 0) -
    plan.reduce((sum, meal) => sum + meal.items.length, 0);
  const warning =
    dropped === 0
      ? null
      : catalog.ok
        ? `${dropped} item${dropped === 1 ? " is" : "s are"} no longer in the PandaDoc catering list and ${dropped === 1 ? "was" : "were"} left off.`
        : `PandaDoc couldn't be reached, so ${dropped} newly added item${dropped === 1 ? " was" : "s were"} not saved. Everything else saved; add ${dropped === 1 ? "it" : "them"} again in a few minutes.`;

  return { ok: true, plan, warning };
}
