import { beforeEach, describe, expect, expectTypeOf, it } from 'vitest';
import { is } from '@/planner';
import { capRules, defaultRules, pairingCategories, ruleDays, RuleSpecSchema } from '@/rules';
import { db } from '@/db/client';
import { runSeed } from '@/db/seed';
import { ensurePartsAndTagGroups } from '@/db/parts-store';
import { CONVERTED_TAG_GROUP_KEYS, CONVERTED_TAG_GROUPS } from '@/db/parts';
import { resolveSeededCurryCompatibilityIds } from '@/db/seed-data';
import { getCategoriesByPart } from '@/services/category-db';
import { getComponentsByPart, getOwnedRule, getOwnedRules } from '@/services/food-db';
import { getParts } from '@/services/parts-db';
import { deleteCategory } from '@/services/category-db';
import { deleteComponent } from '@/services/food-db';
import { deletePart } from '@/services/parts-edit';
import { deleteTagGroup } from '@/services/tag-groups-db';
import { loadPlanningInput } from '@/services/planning';
import type { ComponentRecord } from '@/types/component';
import type { ConvertedPartKey } from '@/types/part';

/** The categories of the starting part carrying `legacy`, by name. */
const categoriesOf = async (legacy: ConvertedPartKey) => getCategoriesByPart((await getParts()).find((p) => p.legacy === legacy)!.id);
import { OLD_DISH_KEYS, type OldDish } from './old-dish';
import { materializePooriSeed, materializeSeedComponents } from './seed-data';

/**
 * The seed data's own record of each stored dish (its type, curry type and tags): the stored dishes keep none of it.
 * The seed adds Poori first, then the rest in seed order, so the dishes pair up with it in id order.
 */
async function seedRows(): Promise<Map<number, Omit<OldDish, 'id'>>> {
  const lookup = { base: { 'rice-based': 1, 'bread-based': 2, other: 3 }, extra: { liquid: 11, crunchy: 12, condiment: 13, dairy: 14, sweet: 15 } };
  const rows = [materializePooriSeed(lookup), ...materializeSeedComponents(lookup).filter((c) => c.name !== 'Poori')];
  const stored = await db.components.orderBy('id').toArray();
  expect(stored.map((c) => c.name)).toEqual(rows.map((c) => c.name));
  return new Map(stored.map((c, i) => [c.id, rows[i]]));
}

describe('runSeed', () => {
  beforeEach(async () => {
    await db.categories.clear();
    await db.components.clear();
    await db.preferences.clear();
    await db.rules.clear();
    await db.parts.clear();
    await db.tag_groups.clear();
    await db.app_state.clear();
  });

  it('seeds once when two calls overlap', async () => {
    await runSeed();
    const once = { components: await db.components.count(), rules: await db.rules.count(), categories: await db.categories.count() };
    await db.categories.clear();
    await db.components.clear();
    await db.rules.clear();
    await db.app_state.clear(); // the first-run flag is what says the library is new

    await Promise.all([runSeed(), runSeed()]);

    expect({ components: await db.components.count(), rules: await db.rules.count(), categories: await db.categories.count() }).toEqual(once);
  });

  it('creates built-in base and extra category rows before seed-dependent records', async () => {
    await runSeed();

    const baseCategories = await categoriesOf('base');
    const extraCategories = await categoriesOf('extra');

    expect(baseCategories.map((category) => category.name)).toEqual([
      'bread-based',
      'other',
      'rice-based',
    ]);
    expect(extraCategories.map((category) => category.name)).toEqual([
      'condiment',
      'crunchy',
      'dairy',
      'liquid',
      'sweet',
    ]);
  });

  it('covers all four component types with category-backed component data', async () => {
    await runSeed();

    const [bases, curries, subzis, extras] = await Promise.all((await getParts()).map((p) => getComponentsByPart(p.id)));

    expect(bases.length).toBeGreaterThanOrEqual(20);
    expect(curries.length).toBeGreaterThanOrEqual(20);
    expect(subzis.length).toBeGreaterThanOrEqual(15);
    expect(extras.length).toBeGreaterThanOrEqual(15);

    for (const base of bases) {
      expect(base.category_id).toEqual(expect.any(Number));
    }

    for (const extra of extras) {
      expect(extra.category_id).toEqual(expect.any(Number));
      expect(extra).not.toHaveProperty('compatible_base_category_ids');
      expect(extra).not.toHaveProperty('compatible_base_types');
    }

    const baseCategories = await categoriesOf('base');
    const baseIdsByName = Object.fromEntries(
      baseCategories.map((category) => [category.name, category.id]),
    );
    const sambar = curries.find((component) => component.name === 'Sambar');
    const rasam = curries.find((component) => component.name === 'Rasam');

    // Curated pairings are seeded as rules each curry owns, not as component fields.
    expect(sambar).not.toHaveProperty('compatible_base_category_ids');
    expect(pairingCategories((await getOwnedRule(sambar!.id, `with:${(await getParts())[0].id}:category`))!)).toEqual([
      baseIdsByName['rice-based'],
      baseIdsByName['other'],
    ]);
    // Rasam's curated list is empty: it is never planned automatically.
    expect(await getOwnedRule(rasam!.id, `with:${(await getParts())[0].id}:category`)).toBeUndefined();
    expect(await getOwnedRule(rasam!.id, 'exclude')).toBeDefined();
    // Every seeded curry has a curated pairing or is never planned automatically.
    for (const curry of curries) {
      const owned = (await getOwnedRules(curry.id)).filter((r) => r.spec.template !== 'allowed_days');
      expect(owned, curry.name).toHaveLength(1);
      expect(owned[0].spec).toMatchObject({ params: { match: is('id', curry.id) } });
    }
  });

  it('turns the calendar tags in the seed data into day rules each dish owns', async () => {
    await runSeed();
    const components = await db.components.toArray();
    // Only fasting and festive stay tags (values 1 and 2 of the Occasion group); the days became rules.
    const occasion = (await db.tag_groups.toArray()).find((g) => g.legacy === 'occasion')!;
    expect(occasion.values.map((v) => v.name)).toEqual(['fasting', 'festive']);
    for (const c of components) expect((c.tags?.[occasion.id] ?? []).every((v) => v === 1 || v === 2), c.name).toBe(true);
    const dayRules = (await getOwnedRules()).filter((r) => r.spec.template === 'allowed_days');
    expect(dayRules.length).toBeGreaterThan(0);
    for (const r of dayRules) expect(ruleDays(r)).toEqual(['saturday', 'sunday']);
  });

  it('keeps a dish to its part, category and tags in the domain type contract', () => {
    expectTypeOf<ComponentRecord>().not.toHaveProperty('compatible_base_category_ids');
    expectTypeOf<ComponentRecord>().not.toHaveProperty('componentType');
    expectTypeOf<ComponentRecord>().not.toHaveProperty('dietary_tags');
    expectTypeOf<ComponentRecord['part_id']>().toEqualTypeOf<number>();
  });

  it('resolves curated curry compatibility only for exact seeded names', () => {
    const categoryLookup = {
      base: {
        'bread-based': 1,
        other: 2,
        'rice-based': 3,
      },
      extra: {
        condiment: 4,
        crunchy: 5,
        dairy: 6,
        liquid: 7,
        sweet: 8,
      },
    } as const;

    expect(resolveSeededCurryCompatibilityIds('Sambar', categoryLookup)).toEqual([3, 2]);
    expect(resolveSeededCurryCompatibilityIds('Rasam', categoryLookup)).toEqual([]);
    expect(resolveSeededCurryCompatibilityIds('Sambar Deluxe', categoryLookup)).toBeUndefined();
  });

  it('seeds the default rules, with the extras limits as rules, and base-category meal windows', async () => {
    await runSeed();

    const rules = await db.rules.toArray();
    const categoryRuleNames = new Set([
      'Other: breakfast and dinner',
      'Rice-based: lunch only',
      'Bread-based: dinner only',
    ]);

    expect(await db.preferences.count()).toBe(0);
    const parts = await getParts();
    for (const r of defaultRules(parts, { breakfast: 2, lunch: 3, dinner: 3 })) {
      expect(rules.find((s) => s.default_key === r.default_key), r.name).toMatchObject({ name: r.name, spec: r.spec });
    }
    expect(rules.filter((r) => r.default_key).map((r) => r.default_key).sort()).toEqual(defaultRules(parts).map((r) => r.default_key).sort());

    for (const rule of rules.filter((candidate) => categoryRuleNames.has(candidate.name))) {
      expect(rule.spec).toMatchObject({
        template: 'allowed_meals',
        params: { match: { field: 'category', op: 'eq', value: expect.any(Number) } },
      });
    }
    // Each window names a base category, which the seeded bases carry.
    const bases = await getComponentsByPart((await getParts())[0].id);
    for (const rule of rules.filter((candidate) => categoryRuleNames.has(candidate.name))) {
      const category = (rule.spec.params as { match: { value: number } }).match.value;
      expect(bases.some((b) => b.category_id === category), rule.name).toBe(true);
    }
    expect(JSON.stringify(rules.filter((r) => r.owner_component_id === undefined).map((r) => r.spec))).not.toMatch(/componentType|base_category_id|extra_category_id|curry_category/);

    const pooriRule = rules.find((rule) => rule.name === 'Poori: breakfast only');
    expect(pooriRule?.spec).toMatchObject({ template: 'allowed_meals', params: { match: { field: 'id' }, meals: ['breakfast'] } });
    // Every seeded rule is valid and applies.
    expect(rules.every((rule) => RuleSpecSchema.safeParse(rule.spec).success)).toBe(true);
  });

  it('gives a new library one curry and one subzi per meal as two rules, right after the defaults', async () => {
    await runSeed();

    const rules = await db.rules.orderBy('id').toArray();
    const parts = await getParts();
    const defaults = defaultRules(parts).length;
    expect(rules.slice(0, defaults).every((r) => r.default_key)).toBe(true);
    const caps = rules.slice(defaults, defaults + 2);
    expect(caps.map(({ name, spec, enabled }) => ({ name, spec, enabled }))).toEqual(capRules(parts).map((r) => ({ ...r, enabled: true })));
    expect(caps.map((r) => r.name)).toEqual(['At most one Curry per meal', 'At most one Subzi per meal']);
    expect(rules.filter((r) => r.name.startsWith('At most one '))).toHaveLength(2);
  });

  it('is idempotent and does not duplicate seeded categories or components', async () => {
    await runSeed();
    const categoryCountAfterFirst = await db.categories.count();
    const componentCountAfterFirst = await db.components.count();

    await runSeed();

    expect(await db.categories.count()).toBe(categoryCountAfterFirst);
    expect(await db.components.count()).toBe(componentCountAfterFirst);
  });

  describe('parts and tag groups', () => {
    it('gives a new library the four parts and four tag groups, and every dish its part, category and tags', async () => {
      await runSeed();

      const parts = (await db.parts.toArray()).sort((a, b) => a.position - b.position);
      expect(parts.map((p) => [p.name, p.varied])).toEqual([['Base', true], ['Curry', true], ['Subzi', true], ['Extras', false]]);
      const groups = (await db.tag_groups.toArray()).sort((a, b) => a.position - b.position);
      expect(groups.map((g) => g.name)).toEqual(CONVERTED_TAG_GROUP_KEYS.map((k) => CONVERTED_TAG_GROUPS[k].name));

      const [basePart, curryPart, subziPart, extraPart] = parts.map((p) => p.id);
      const partOf = { base: basePart, curry: curryPart, subzi: subziPart, extra: extraPart };
      const components = await db.components.toArray();
      const categories = await db.categories.toArray();
      expect(components.length).toBeGreaterThan(0);
      const seed = await seedRows();
      for (const c of components) {
        const row = seed.get(c.id)!;
        expect(c.part_id).toBe(partOf[row.componentType!]);
        expect(Object.keys(c.tags).map(Number).sort()).toEqual(groups.map((g) => g.id).sort());
        // Stored with its part, category and tags only.
        for (const k of OLD_DISH_KEYS) expect(c, `${c.name} ${k}`).not.toHaveProperty(k);
        if (row.componentType === 'curry' && row.curry_category) {
          const cat = categories.find((x) => x.id === c.category_id);
          expect(cat).toMatchObject({ name: row.curry_category, part_id: curryPart });
        }
      }
      expect(components.filter((c) => seed.get(c.id)?.curry_category).length).toBeGreaterThan(0);
      // Every seeded category carries its part only: no stored kind (v29).
      for (const cat of categories) {
        expect([basePart, extraPart, curryPart]).toContain(cat.part_id);
        expect(cat).not.toHaveProperty('kind');
      }
      expect(new Set(categories.filter((c) => c.part_id === curryPart).map((c) => c.name)).size)
        .toBe(categories.filter((c) => c.part_id === curryPart).length);
      expect(components.some((c) => (seed.get(c.id)?.dietary_tags ?? []).length > 0 && Object.values(c.tags).some((v) => v.length > 0))).toBe(true);
    });

    it('creates no duplicate parts, tag groups or curry categories when run twice', async () => {
      await runSeed();
      const once = { parts: await db.parts.count(), groups: await db.tag_groups.count(), categories: await db.categories.count() };
      await db.components.clear();
      await db.rules.clear();

      await runSeed();

      expect({ parts: await db.parts.count(), groups: await db.tag_groups.count(), categories: await db.categories.count() }).toEqual(once);
    });

    it('returns the parts and tag groups a database already has, unchanged', async () => {
      const first = await ensurePartsAndTagGroups();
      expect(first.parts).toHaveLength(4);
      expect(first.tagGroups).toHaveLength(4);
      await db.parts.update(first.parts[0].id, { varied: false });

      const again = await ensurePartsAndTagGroups();

      expect(again.parts.map((p) => [p.name, p.varied])).toEqual([['Base', false], ['Curry', true], ['Subzi', true], ['Extras', false]]);
      expect(await db.parts.count()).toBe(4);
      expect(await db.tag_groups.count()).toBe(4);
      expect(again.tagGroups.map((g) => g.id)).toEqual(first.tagGroups.map((g) => g.id));
    });

    it('gives a library that holds some parts none of the starting ones, and does not seed it', async () => {
      const at = new Date().toISOString();
      await db.parts.bulkAdd([
        { name: 'Curry', position: 0, varied: true, legacy: 'curry', created_at: at },
        { name: 'Base', position: 1, varied: true, legacy: 'base', created_at: at },
      ] as never[]);

      await runSeed();

      expect((await db.parts.toArray()).map((p) => p.name)).toEqual(['Curry', 'Base']);
      expect(await db.components.count()).toBe(0);
    });

    it('creates no fifth part or fifth tag group when the converted ones were renamed', async () => {
      const { parts, tagGroups } = await ensurePartsAndTagGroups();
      await db.parts.update(parts[0].id, { name: 'Mains' });
      await db.tag_groups.update(tagGroups[2].id, { name: 'Where from' });

      await runSeed();

      expect((await db.parts.toArray()).map((p) => [p.name, p.legacy])).toEqual([
        ['Mains', 'base'], ['Curry', 'curry'], ['Subzi', 'subzi'], ['Extras', 'extra'],
      ]);
      expect(await db.tag_groups.count()).toBe(4);
      const idOfBase = parts[0].id;
      const dishes = await db.components.toArray();
      const seed = await seedRows();
      const bases = dishes.filter((d) => seed.get(d.id)?.componentType === 'base');
      expect(bases.length).toBeGreaterThan(0);
      for (const c of bases) expect(c.part_id).toBe(idOfBase);
    });

    it('never recreates a starting part the user deleted', async () => {
      await ensurePartsAndTagGroups();
      const extras = (await db.parts.toArray()).find((p) => p.legacy === 'extra')!;
      await db.parts.delete(extras.id);

      const { parts } = await ensurePartsAndTagGroups();

      expect(parts.map((p) => p.name)).toEqual(['Base', 'Curry', 'Subzi']);
    });

    it('never recreates a starting tag group the user deleted, and then does not seed (the seed needs all four)', async () => {
      await ensurePartsAndTagGroups();
      const region = (await db.tag_groups.toArray()).find((g) => g.name === 'Region')!;
      await db.tag_groups.delete(region.id);

      await runSeed();

      expect((await db.tag_groups.toArray()).map((g) => g.name)).toEqual(['Dietary', 'Protein', 'Occasion']);
      expect(await db.components.count()).toBe(0);
    });
    it('recreates nothing when every dish, part and tag group was deleted and the seed runs again', async () => {
      await runSeed();
      await db.components.clear();
      await db.categories.clear();
      await db.rules.clear();
      await db.parts.clear();
      await db.tag_groups.clear();

      await runSeed();

      expect(await db.parts.count()).toBe(0);
      expect(await db.tag_groups.count()).toBe(0);
      expect(await db.components.count()).toBe(0);
      expect(await db.rules.count()).toBe(0);
      expect(await db.categories.count()).toBe(0);
    });

    it('does not seed a started library that has parts and no dishes', async () => {
      await ensurePartsAndTagGroups();
      await db.app_state.put({ id: 'app', initialised: true });

      await runSeed();

      expect(await db.components.count()).toBe(0);
      expect(await db.rules.count()).toBe(0);
      expect(await db.parts.count()).toBe(4);
    });

    it('seeds a new library as before and ends started', async () => {
      expect(await db.app_state.get('app')).toBeUndefined();

      await runSeed();

      // Guided setup waits for a library that was just given its dishes.
      expect(await db.app_state.get('app')).toEqual({ id: 'app', initialised: true, setup: 'pending' });
      expect(await db.parts.count()).toBe(4);
      expect(await db.components.count()).toBeGreaterThan(0);
    });

    it('creates one set of starting parts when two calls overlap', async () => {
      await Promise.all([runSeed(), runSeed()]);

      expect(await db.parts.count()).toBe(4);
      expect(await db.tag_groups.count()).toBe(4);
    });

    it('leaves everything deleted after the database is closed and opened again', async () => {
      await runSeed();
      for (const c of await db.components.toArray()) await deleteComponent(c.id);
      for (const c of await db.categories.toArray()) await deleteCategory(c.id);
      for (const p of await getParts()) await deletePart(p.id);
      for (const g of await db.tag_groups.toArray()) await deleteTagGroup(g.id);

      db.close();
      await db.open();
      await runSeed();
      const input = await loadPlanningInput();

      expect(input.parts).toEqual([]);
      expect(input.library).toEqual([]);
      expect(input.categories).toEqual([]);
      expect(await db.tag_groups.count()).toBe(0);
      expect(await db.parts.count()).toBe(0);
      expect(await db.components.count()).toBe(0);
      expect(await db.categories.count()).toBe(0);
      // Every rule that named a deleted part, dish, category or tag went with it; only the two frequency preferences name none.
      expect((await db.rules.toArray()).map((r) => r.default_key).sort()).toEqual(['avoid-rare', 'prefer-frequent']);
    });

    it('marks the library started even when the seed is skipped, so parts deleted afterwards stay deleted', async () => {
      // A new library holding only three of the four starting tag groups: the parts are made, the seed is skipped.
      const at = new Date().toISOString();
      await db.tag_groups.bulkAdd(CONVERTED_TAG_GROUP_KEYS.slice(0, 3).map((k, position) => {
        const { name, multiple, values } = CONVERTED_TAG_GROUPS[k];
        return { name, position, multiple, values: values.map((v, i) => ({ id: i + 1, name: v })), legacy: k, created_at: at };
      }) as never[]);
      await runSeed();
      expect(await db.parts.count()).toBe(4);
      expect(await db.components.count()).toBe(0);
      await db.parts.clear();

      await runSeed();

      expect(await db.parts.count()).toBe(0);
    });
  });
});
