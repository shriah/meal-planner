import { db } from '@/db/client';
import { ingredientKey } from '@/lib/ingredients';
import { getActivePlan, getWeekPlan } from '@/services/plan-db';
import { getISOWeekStart } from '@/services/week-utils';
import type { IngredientRecord, ShopGroupId, ShoppingListRecord } from '@/types/ingredient';
import type { WeeklyPlan } from '@/types/plan';

/** The plan the board shows for a week: the active plan for this week, the saved one for any other. */
export async function getShownPlan(weekStart: string): Promise<WeeklyPlan | undefined> {
  if (weekStart === getISOWeekStart(new Date())) return (await getActivePlan())?.plan;
  return (await getWeekPlan(weekStart))?.slots;
}

/** The ingredients whose shop group is known. */
export async function getIngredients(): Promise<IngredientRecord[]> {
  return db.ingredients.toArray();
}

/** Remembers where an ingredient is found, for every week. */
export async function setIngredientGroup(name: string, group: ShopGroupId): Promise<void> {
  await db.ingredients.put({ key: ingredientKey(name), name, group });
}

export async function getShoppingList(weekStart: string): Promise<ShoppingListRecord | undefined> {
  return db.shopping_lists.get(weekStart);
}

async function changeList(weekStart: string, change: (list: ShoppingListRecord) => Partial<ShoppingListRecord>): Promise<void> {
  await db.transaction('rw', db.shopping_lists, async () => {
    const list = (await db.shopping_lists.get(weekStart)) ?? { week_start: weekStart, ticked: [], own: [] };
    await db.shopping_lists.put({ ...list, ...change(list) });
  });
}

const without = (names: readonly string[], key: string) => names.filter((n) => ingredientKey(n) !== key);

export async function setTicked(weekStart: string, key: string, ticked: boolean): Promise<void> {
  await changeList(weekStart, (list) => ({ ticked: ticked ? [...without(list.ticked, key), key] : without(list.ticked, key) }));
}

/** Adds a line of the person's own, not ticked. A line the week already has keeps one entry. */
export async function addOwnLine(weekStart: string, name: string): Promise<void> {
  const key = ingredientKey(name);
  if (!key) return;
  await changeList(weekStart, (list) => ({ own: [...without(list.own, key), name.trim()], ticked: without(list.ticked, key) }));
}

/** Takes the person's own line off. An ingredient a planned dish needs stays on the list, ticked or not as it was. */
export async function removeOwnLine(weekStart: string, key: string): Promise<void> {
  await changeList(weekStart, (list) => ({ own: without(list.own, key) }));
}
