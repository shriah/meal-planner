'use client'

import { useEffect, useState } from 'react';
import { db, type RuleRecord } from '@/db/client';
import { is, type Matcher, type Meal } from '@/planner';
import { capRules, dayRule, defaultRules, exclusionRule, pairingRule } from '@/rules';
import type { OldDish } from '@/db/old-dish';
import type { CategoryKind } from '@/types/category';
import { convertDish, convertLibrary, CONVERTED_TAG_GROUP_KEYS, storedDish } from '@/db/parts';
import { ensurePartsAndTagGroups, loadConvertLookup } from '@/db/parts-store';

type SeedData = typeof import('@/db/seed-data');

// One read and one bulk add: a per-name async loop here lost the seed transaction (Dexie's zone).
async function ensureSeedCategories({ BUILT_IN_BASE_SEED_NAMES, BUILT_IN_EXTRA_SEED_NAMES }: SeedData, partOfKind: { base: number; extra: number }): Promise<{
  base: Record<string, number>;
  extra: Record<string, number>;
}> {
  const wanted: [CategoryKind, readonly string[]][] = [['base', BUILT_IN_BASE_SEED_NAMES], ['extra', BUILT_IN_EXTRA_SEED_NAMES]];
  const byKey = new Map((await db.categories.toArray()).map((category) => [`${category.kind}:${category.name}`, category.id]));

  const now = new Date().toISOString();
  const missing = wanted.flatMap(([kind, names]) => names.filter((name) => !byKey.has(`${kind}:${name}`)).map((name) => ({ kind, name, part_id: partOfKind[kind as 'base' | 'extra'], created_at: now })));
  const ids = await db.categories.bulkAdd(missing, { allKeys: true });
  missing.forEach((c, i) => byKey.set(`${c.kind}:${c.name}`, Number(ids[i])));

  const lookup = (kind: CategoryKind, names: readonly string[]) => Object.fromEntries(names.map((name) => [name, byKey.get(`${kind}:${name}`)!]));
  return { base: lookup('base', BUILT_IN_BASE_SEED_NAMES), extra: lookup('extra', BUILT_IN_EXTRA_SEED_NAMES) };
}

let seeding: Promise<void> | undefined;

/** Seeds an empty library. React runs effects twice in development, so overlapping calls share one run. */
export function runSeed(): Promise<void> {
  seeding ??= (async () => {
    const data = await import('@/db/seed-data');
    await db.transaction('rw', db.categories, db.components, db.rules, db.parts, db.tag_groups, () => seed(data));
  })().finally(() => { seeding = undefined; });
  return seeding;
}

async function seed(data: SeedData): Promise<void> {
  // A new library gets its starting parts and tag groups; planning reads them without writing.
  const { parts: storedParts } = await ensurePartsAndTagGroups();
  const count = await db.components.count();
  if (count > 0) return; // Already seeded
  // The seed is written over the four starting parts and tag groups; a library that deleted one is not seeded.
  const starting = await loadConvertLookup();
  if (!starting) return;

  const {
    materializePooriSeed,
    materializeSeedComponents,
    resolveSeededCurryCompatibilityIds,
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
  const stored = new Set(existing.filter((c) => c.kind === 'curry').map((c) => c.name));
  await db.categories.bulkAdd(newCategories.filter((c) => !stored.has(c.name)));
  const lookup = (await loadConvertLookup())!;
  // The seed data is written in the old terms: each dish is converted, then stored with its part, category and tags only.
  const pooriRecord = convertDish(seededPoori as OldDish, lookup);

  // Insert Poori first to capture its auto-assigned ID
  const pooriId = (await db.components.add(storedDish(pooriRecord))) as number;

  // Insert remaining components (everything except Poori)
  const rest = seededRest.map((c) => convertDish(c as OldDish, lookup));
  const restIds = await db.components.bulkAdd(rest.map(storedDish), { allKeys: true });

  const now = new Date().toISOString();
  await db.rules.bulkAdd([...defaultRules(storedParts, { breakfast: 2, lunch: 3, dinner: 3 }), ...capRules(storedParts)].map((r) => ({ ...r, enabled: true, created_at: now })));

  // Default rules: which meals each kind of base suits.
  const onlyAt = (name: string, match: Matcher, meals: Meal[]): Omit<RuleRecord, 'id'> => ({
    name,
    enabled: true,
    spec: { template: 'allowed_meals', params: { match, meals, strength: 'must' } },
    created_at: now,
  });
  await db.rules.bulkAdd([
    onlyAt('Other: breakfast and dinner', is('category', categoryLookup.base.other), ['breakfast', 'dinner']),
    onlyAt('Rice-based: lunch only', is('category', categoryLookup.base['rice-based']), ['lunch']),
    onlyAt('Bread-based: dinner only', is('category', categoryLookup.base['bread-based']), ['dinner']),
    onlyAt('Poori: breakfast only', is('id', pooriId), ['breakfast']),
  ]);

  // Curated curry pairings and the days a dish suits, owned by each dish so they are edited from its form.
  // A curated empty pairing means the curry is never planned automatically.
  const seeded = [{ id: pooriId, c: pooriRecord }, ...rest.map((c, i) => ({ id: restIds[i], c }))];
  const owned = seeded.flatMap(({ id, c }) => {
    const dish = { id, name: c.name };
    const bases = c.componentType === 'curry' ? resolveSeededCurryCompatibilityIds(c.name, categoryLookup) : undefined;
    const days = seededDays(c.name);
    return [
      ...(bases ? [bases.length ? pairingRule(dish, bases, storedParts) : exclusionRule(dish)] : []),
      ...(days ? [dayRule(dish, days)] : []),
    ];
  });
  await db.rules.bulkAdd(owned.map((r) => ({ ...r, enabled: true, created_at: now })));
}

export function SeedBootstrap({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    runSeed().then(() => setReady(true));
  }, []);

  if (!ready) return null;
  return <>{children}</>;
}
