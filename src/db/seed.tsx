import { isInitialised, markInitialised } from '@/db/app-state';
import { db, type RuleRecord } from '@/db/client';
import { is, type Matcher, type Meal } from '@/planner';
import { capRules, dayRule, defaultRules, exclusionRule, linkRule, pairingRule } from '@/rules';
import { mealSetupKey } from '@/setup/keys';
import type { OldDish } from '@/db/old-dish';
import { convertDish, convertLibrary, CONVERTED_TAG_GROUP_KEYS, storedDish } from '@/db/parts';
import { ensurePartsAndTagGroups, loadConvertLookup } from '@/db/parts-store';
import { STARTER_INGREDIENTS, withStarterIngredients } from '@/db/starter-ingredients';

type SeedData = typeof import('@/db/seed-data');

// One read and one bulk add: a per-name async loop here lost the seed transaction (Dexie's zone).
// A category is found by its part and name; a new one carries its part only.
async function ensureSeedCategories({ BUILT_IN_BASE_SEED_NAMES, BUILT_IN_EXTRA_SEED_NAMES }: SeedData, partOfKind: { base: number; extra: number }): Promise<{
  base: Record<string, number>;
  extra: Record<string, number>;
}> {
  const wanted: [number, readonly string[]][] = [[partOfKind.base, BUILT_IN_BASE_SEED_NAMES], [partOfKind.extra, BUILT_IN_EXTRA_SEED_NAMES]];
  const byKey = new Map((await db.categories.toArray()).map((category) => [`${category.part_id}:${category.name}`, category.id]));

  const now = new Date().toISOString();
  const missing = wanted.flatMap(([part_id, names]) => names.filter((name) => !byKey.has(`${part_id}:${name}`)).map((name) => ({ name, part_id, created_at: now })));
  const ids = await db.categories.bulkAdd(missing, { allKeys: true });
  missing.forEach((c, i) => byKey.set(`${c.part_id}:${c.name}`, Number(ids[i])));

  const lookup = (part: number, names: readonly string[]) => Object.fromEntries(names.map((name) => [name, byKey.get(`${part}:${name}`)!]));
  return { base: lookup(partOfKind.base, BUILT_IN_BASE_SEED_NAMES), extra: lookup(partOfKind.extra, BUILT_IN_EXTRA_SEED_NAMES) };
}

let seeding: Promise<void> | undefined;

/** Seeds a new library (first-run flag unset). React runs effects twice in development, so overlapping calls share one run. */
export function runSeed(): Promise<void> {
  seeding ??= (async () => {
    const data = await import('@/db/seed-data');
    await db.transaction('rw', [db.categories, db.components, db.rules, db.parts, db.tag_groups, db.app_state, db.ingredients], () => seed(data));
  })().finally(() => { seeding = undefined; });
  return seeding;
}

async function seed(data: SeedData): Promise<void> {
  // Starting data is created only while the first-run flag is unset: a library the user emptied stays empty.
  if (await isInitialised()) return;
  // A new library gets its starting parts and tag groups; planning reads them without writing.
  const { parts: storedParts } = await ensurePartsAndTagGroups();
  // Set on every path from here (it must follow the line above, which reads it): the seed is one transaction,
  // so a failure rolls the flag back with the rest.
  await markInitialised();
  await db.ingredients.bulkPut(STARTER_INGREDIENTS);
  const count = await db.components.count();
  if (count > 0) return; // Already seeded
  const starting = await loadConvertLookup();
  // The seed is written over the four starting parts and tag groups; a library that deleted one is not seeded.
  if (!starting) return;

  const {
    materializePooriSeed,
    materializeSeedComponents,
    resolveSeededCurryCompatibilityIds,
    seededComesWith,
    seededDays,
  } = data;
  const parts = starting.parts;
  const tagGroupIds = Object.fromEntries(CONVERTED_TAG_GROUP_KEYS.map((k) => [k, starting.tagGroups[k].id])) as Record<(typeof CONVERTED_TAG_GROUP_KEYS)[number], number>;

  const categoryLookup = await ensureSeedCategories(data, { base: parts.base, extra: parts.extra });
  const seededPoori = materializePooriSeed(categoryLookup);
  const seededRest = materializeSeedComponents(categoryLookup).filter((c) => c.name !== 'Poori');

  // Curry categories for the curry types the seeded curries use; one already stored is reused.
  const existing = await db.categories.toArray();
  const { newCategories } = convertLibrary(
    { categories: existing, components: [seededPoori, ...seededRest] as OldDish[] },
    { parts, tagGroups: tagGroupIds },
  );
  const stored = new Set(existing.filter((c) => c.part_id === parts.curry).map((c) => c.name));
  // The conversion gives a new curry category the old curry kind (the upgrades read it); the seed stores its part only.
  await db.categories.bulkAdd(newCategories.filter((c) => !stored.has(c.name)).map(({ name, part_id, created_at }) => ({ name, part_id, created_at })));
  const lookup = (await loadConvertLookup())!;
  // The seed data is written in the old terms: each dish is converted, then stored with its part, category and tags only.
  const pooriRecord = convertDish(seededPoori as OldDish, lookup);

  // Insert Poori first to capture its auto-assigned ID
  const pooriId = (await db.components.add(withStarterIngredients(storedDish(pooriRecord)))) as number;

  // Insert remaining components (everything except Poori)
  const rest = seededRest.map((c) => convertDish(c as OldDish, lookup));
  const restIds = await db.components.bulkAdd(rest.map((c) => withStarterIngredients(storedDish(c))), { allKeys: true });

  const now = new Date().toISOString();
  await db.rules.bulkAdd([...defaultRules(storedParts, { breakfast: 2, lunch: 3, dinner: 3 }), ...capRules(storedParts)].map((r) => ({ ...r, enabled: true, created_at: now })));

  // Default rules: which meals each kind of base suits. The ones about a category are the starting answer to guided
  // setup's "what is each meal", so they carry its key and setup may replace them.
  const onlyAt = (name: string, match: Matcher, meals: Meal[], setup_key?: string): Omit<RuleRecord, 'id'> => ({
    name,
    ...(setup_key !== undefined && { setup_key }),
    enabled: true,
    spec: { template: 'allowed_meals', params: { match, meals, strength: 'must' } },
    created_at: now,
  });
  await db.rules.bulkAdd([
    onlyAt('Other: breakfast and dinner', is('category', categoryLookup.base.other), ['breakfast', 'dinner'], mealSetupKey(categoryLookup.base.other)),
    onlyAt('Rice-based: lunch only', is('category', categoryLookup.base['rice-based']), ['lunch'], mealSetupKey(categoryLookup.base['rice-based'])),
    onlyAt('Bread-based: dinner only', is('category', categoryLookup.base['bread-based']), ['dinner'], mealSetupKey(categoryLookup.base['bread-based'])),
    onlyAt('Poori: breakfast only', is('id', pooriId), ['breakfast']),
  ]);

  // Curated curry pairings, the extras a dish comes with and the days it suits, owned by each dish so they are edited from its form.
  // A curated empty pairing means the curry is never planned automatically.
  const seeded = [{ id: pooriId, c: pooriRecord }, ...rest.map((c, i) => ({ id: restIds[i], c }))];
  const owned = seeded.flatMap(({ id, c }) => {
    const dish = { id, name: c.name };
    const bases = c.componentType === 'curry' ? resolveSeededCurryCompatibilityIds(c.name, categoryLookup) : undefined;
    const days = seededDays(c.name);
    const extras = c.componentType === 'base' ? seededComesWith(c.name) : undefined;
    // Sambar and Rasam are both a curry and an extra: a meal holds one or the other.
    const twins = c.componentType === 'extra' ? seeded.filter((s) => s.c.componentType === 'curry' && s.c.name === c.name).map((s) => s.id) : [];
    const brought = seeded.filter((s) => s.c.componentType === 'extra' && extras?.includes(s.c.name)).map((s) => s.id);
    return [
      ...(bases ? [bases.length ? pairingRule(dish, bases, storedParts) : exclusionRule(dish)] : []),
      // Usually, so a household that never wants any of them does not get a week with a broken rule.
      ...(brought.length ? [linkRule(dish, { mode: 'comes', target: { part: parts.extra, kind: 'dish' }, values: brought, strength: 'usually' }, storedParts)] : []),
      ...(twins.length ? [linkRule(dish, { mode: 'never', target: { part: parts.curry, kind: 'dish' }, values: twins }, storedParts)] : []),
      ...(days ? [dayRule(dish, days)] : []),
    ];
  });
  await db.rules.bulkAdd(owned.map((r) => ({ ...r, enabled: true, created_at: now })));
  // Only a library that was just given its starting dishes is offered guided setup.
  await db.app_state.update('app', { setup: 'pending' });
}
