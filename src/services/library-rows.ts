// The library as the rows `addCuisines` works on, and storing what it added.
import { FIRST_CUISINES } from '@/cuisines';
import type { LibraryRows } from '@/cuisines/add-cuisines';
import { db } from '@/db/client';
import type { RuleRecord } from '@/rules';

/** The tables `readLibrary` and `storeLibrary` need in the caller's transaction. */
export const LIBRARY_TABLES = [db.parts, db.categories, db.tag_groups, db.components, db.rules, db.ingredients, db.saved_plans, db.app_state];

/** The largest whole number anywhere in `value`, as a number or as a key: every id a row names is among them. */
function largestNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : 0;
  if (typeof value !== 'object' || value === null) return 0;
  return Object.entries(value).reduce((max, [key, v]) => Math.max(max, largestNumber(v), Array.isArray(value) || !/^\d{1,9}$/.test(key) ? 0 : Number(key)), 0);
}

const byPosition = <T extends { position: number }>(rows: T[]) => [...rows].sort((a, b) => a.position - b.position);

/** Runs inside a transaction over `LIBRARY_TABLES`, or on its own. */
export async function readLibrary(): Promise<LibraryRows> {
  const [parts, categories, tagGroups, dishes, rules, ingredients, plans, app] = await Promise.all([
    db.parts.toArray(), db.categories.toArray(), db.tag_groups.toArray(), db.components.toArray(), db.rules.toArray(), db.ingredients.toArray(), db.saved_plans.toArray(),
    db.app_state.get('app'),
  ]);
  return {
    parts: byPosition(parts),
    categories,
    tagGroups: byPosition(tagGroups),
    dishes,
    rules: rules as RuleRecord[],
    ingredients,
    cuisines: app?.cuisines ?? FIRST_CUISINES,
    // Deleted rows leave their ids in plans, and in rules about them.
    lastId: largestNumber([parts, categories, tagGroups, dishes, rules, plans]),
  };
}

const changed = <T>(before: readonly T[], after: readonly T[]): T[] => {
  const had = new Set(before);
  return after.filter((row) => !had.has(row));
};

/** Stores the rows `after` has that `before`, read in this same transaction, does not. It deletes nothing. */
export async function storeLibrary(before: LibraryRows, after: LibraryRows): Promise<void> {
  if (before === after) return;
  await Promise.all([
    db.parts.bulkPut(changed(before.parts, after.parts)),
    db.categories.bulkPut(changed(before.categories, after.categories)),
    db.tag_groups.bulkPut(changed(before.tagGroups, after.tagGroups)),
    db.components.bulkPut(changed(before.dishes, after.dishes)),
    db.rules.bulkPut(changed(before.rules, after.rules)),
    db.ingredients.bulkPut(changed(before.ingredients, after.ingredients)),
    db.app_state.update('app', { cuisines: [...after.cuisines] }),
  ]);
}
