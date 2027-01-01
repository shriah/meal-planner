// Upgrading a real v13 database: rules are converted to templates, unconvertible ones are listed once.
import Dexie from 'dexie';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { db, RULE_MIGRATION_NOTICE_ID, RULE_MIGRATION_NOTICE_V27_ID, upgradeSavedMealsV26 } from '@/db/client';
import { all, compileMatcher, is, matcherFields, not, oneOf, type ComponentLike, type Matcher } from '@/planner';
import {
  CONVERTED_TAG_GROUP_KEYS, CONVERTED_TAG_GROUPS, convertedValueIds, legacyPartIds, offListDishNames, tagValueIds, withoutCategoryKind, withoutOldFields, withTagValues, type ConvertLookup,
} from '@/db/parts';
import { convertTagFields, offListRuleNames } from '@/db/rules-over-parts';
import type { TagGroupRecord } from '@/types/tags';
import { OLD_DISH_KEYS, type OldDish } from '@/db/old-dish';
import type { OldCategory } from '@/db/old-category';
import { seedIndianLibrary } from '@/test/indian-library';
import { STARTER_DISH_INGREDIENTS, STARTER_INGREDIENTS } from '@/db/starter-ingredients';
import {
  capRules as newCapRules, compileRules, defaultRules as newDefaultRules, describeLink, describeSpec, libraryNames, linkRule as newLinkRule,
  pairingRule as newPairingRule, parseSpec, readLink as newReadLink, RuleSpecSchema, type RuleRecord,
} from '@/rules';
import { capRules, defaultRules, linkRule, pairingRule } from '@/db/legacy-rules';

const V13_STORES = {
  categories: '++id, kind, name',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, *compatible_base_types, *compatible_base_category_ids, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
};

/** The Occasion tag names a dish holds (the old occasion tags, as v21 made them tags): dishes keep no old list since v28. */
async function occasionTags() {
  const group = (await db.tag_groups.toArray()).find((g) => g.legacy === 'occasion')!;
  return { of: (c: { tags?: Record<number, number[]> } | undefined) => (c?.tags?.[group.id] ?? []).map((id) => group.values.find((v) => v.id === id)!.name) };
}

/** The stored dishes without the ingredients v31 gives the ones named as starter dishes: for tests of earlier versions. */
const withoutIngredients = <T extends object>(row: T): T => Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'ingredients')) as T;
const dishesBeforeV31 = async () => (await db.components.orderBy('id').toArray()).map(withoutIngredients);

// The current plan these tests store at 2026-01-01 has no saved plan for its week, so v32 moves it to one.
const ACTIVE_WEEK = '2025-12-29';
const movedActivePlan = () => db.saved_plans.where('week_start').equals(ACTIVE_WEEK).first();
const savedPlans = async () => (await db.saved_plans.orderBy('id').toArray()).filter((p) => p.week_start !== ACTIVE_WEEK);

const oldRule = (name: string, compiled_filter: unknown, enabled = true) =>
  ({ name, enabled, compiled_filter, created_at: '2026-01-01T00:00:00.000Z' });

// Every test here opens the database at today's version, so the rules each upgrade wrote are seen as v24 converted them
// (parts and categories by id); v21 makes the parts Base, Curry, Subzi and Extras with ids 1 to 4.
const PART = { base: 1, curry: 2, subzi: 3, extra: 4 } as const;
const TODAY_PARTS = [
  { id: 1, name: 'Base', varied: true, legacy: 'base' }, { id: 2, name: 'Curry', varied: true, legacy: 'curry' },
  { id: 3, name: 'Subzi', varied: true, legacy: 'subzi' }, { id: 4, name: 'Extras', varied: false, legacy: 'extra' },
] as const;

describe('v14 rule migration', () => {
  afterAll(() => db.close());

  it('converts old rules by their stated meaning and records the ones it dropped', async () => {
    db.close();
    await Dexie.delete('FoodPlannerDB');

    const v13 = new Dexie('FoodPlannerDB');
    v13.version(13).stores(V13_STORES);
    await v13.open();
    const riceId = (await v13.table('categories').add({ kind: 'base', name: 'rice-based', created_at: '' })) as number;
    const liquidId = (await v13.table('categories').add({ kind: 'extra', name: 'liquid', created_at: '' })) as number;
    const pooriId = (await v13.table('components').add({ name: 'Poori', componentType: 'base', dietary_tags: ['veg'], regional_tags: [], occasion_tags: [], created_at: '' })) as number;
    await v13.table('rules').bulkAdd([
      oldRule('Rice-based: lunch only', { type: 'rule', target: { mode: 'base_category', category_id: riceId }, scope: { days: null, slots: null }, effects: [{ kind: 'allowed_slots', slots: ['lunch'] }] }),
      oldRule('Poori: breakfast only', { type: 'rule', target: { mode: 'component', component_id: pooriId }, scope: { days: null, slots: ['lunch', 'dinner'] }, effects: [{ kind: 'exclude' }] }, false),
      oldRule('Rice with rasam', { type: 'rule', target: { mode: 'base_category', category_id: riceId }, scope: { days: null, slots: null }, effects: [{ kind: 'no_repeat' }, { kind: 'require_extra', category_ids: [liquidId] }] }),
      oldRule('Deleted dish', { type: 'rule', target: { mode: 'component', component_id: 999 }, scope: { days: null, slots: null }, effects: [{ kind: 'exclude' }] }),
      oldRule('Ancient shape', { type: 'no-repeat', component_type: 'curry' }),
    ]);
    v13.close();

    await db.open();

    // v16 also adds the default rules, and v22 the curry and subzi caps; this test is about the converted ones.
    const defaults = new Set([...defaultRules(), ...capRules()].map((r) => r.name));
    const rules = (await db.rules.toArray()).filter((r) => !defaults.has(r.name));
    expect(rules.map((r) => [r.name, r.enabled, r.spec.template])).toEqual([
      ['Rice-based: lunch only', true, 'allowed_meals'],
      ['Poori: breakfast only', false, 'exclude'],
      ['Rice with rasam — No repeats', true, 'no_repeat'],
      ['Rice with rasam — Also include when', true, 'require_with'],
    ]);
    expect(rules.every((r) => RuleSpecSchema.safeParse(r.spec).success)).toBe(true);
    // v14 named the roles a no-repeat counts and an also-include's extra categories; v24 names the parts and categories.
    expect(rules[2].spec).toMatchObject({ params: { parts: [PART.base, PART.curry, PART.subzi] } });
    expect(rules[3].spec).toMatchObject({ params: { categories: [liquidId] } });

    const notice = await db.notices.get(RULE_MIGRATION_NOTICE_ID);
    expect(notice).toMatchObject({ converted: 4, dismissed: false });
    expect(notice?.dropped.map((d) => [d.name, d.reason])).toEqual([
      ['Deleted dish', 'it refers to component #999, which no longer exists'],
      ['Ancient shape', 'it could not be read'],
    ]);
  });

  it('v15 and v16 turn component compatibility lists and calendar tags into rules the component owns', async () => {
    db.close();
    await Dexie.delete('FoodPlannerDB');

    const v14 = new Dexie('FoodPlannerDB');
    v14.version(14).stores({ ...V13_STORES, notices: 'id' });
    await v14.open();
    const riceId = (await v14.table('categories').add({ kind: 'base', name: 'rice-based', created_at: '' })) as number;
    const dish = (name: string, componentType: string, extra: object = {}) =>
      ({ name, componentType, dietary_tags: [], regional_tags: [], occasion_tags: [], created_at: '', ...extra });
    const [sambarId, rasamId, anyId, subziId, anySubziId, papadId, pooriId, weekdayId] = (await v14.table('components').bulkAdd([
      dish('Sambar', 'curry', { compatible_base_category_ids: [riceId, 999] }),
      dish('Rasam', 'curry', { compatible_base_category_ids: [] }),
      dish('Any Curry', 'curry'),
      dish('Bhindi', 'subzi', { compatible_base_category_ids: [riceId], compatible_base_types: ['rice-based'] }),
      dish('Beans', 'subzi', { compatible_base_category_ids: [] }),
      dish('Papad', 'extra', { incompatible_curry_categories: ['soup', 'gravy'] }),
      dish('Puri', 'base', { occasion_tags: ['festive', 'sunday', 'friday'] }),
      // `weekday` used to override named days.
      dish('Upma', 'base', { occasion_tags: ['weekday', 'monday'] }),
    ], { allKeys: true })) as number[];
    v14.close();

    await db.open();

    const rules = (await db.rules.toArray()).filter((r) => r.owner_component_id !== undefined);
    // No curry had a type, so v24 gives "soup" its Curry category.
    const soupId = (await db.categories.toArray()).find((c) => c.part_id === PART.curry && c.name === 'soup')?.id;
    expect(rules.map((r) => [r.name, r.owner_component_id, r.spec])).toEqual([
      ['Sambar: base pairing', sambarId, { template: 'pairs_with', params: { match: is('id', sambarId), categories: [riceId], strength: 'must' } }],
      // An empty subzi list was never enforced, so Beans stays unrestricted.
      ['Bhindi: base pairing', subziId, { template: 'pairs_with', params: { match: is('id', subziId), categories: [riceId], strength: 'must' } }],
      // Unknown curry types are dropped.
      ['Papad: not with these curries', papadId, {
        template: 'avoid_with',
        params: { match: is('id', papadId), with: all(is('part', PART.curry), oneOf('category', [soupId!])), strength: 'must' },
      }],
      // v16: an empty curry pairing becomes "never planned automatically"; calendar tags become days.
      ['Rasam: never planned automatically', rasamId, { template: 'exclude', params: { match: is('id', rasamId), strength: 'must' } }],
      ['Puri: only on certain days', pooriId, { template: 'allowed_days', params: { match: is('id', pooriId), days: ['friday', 'sunday'], strength: 'must' } }],
      ['Upma: only on certain days', weekdayId, {
        template: 'allowed_days', params: { match: is('id', weekdayId), days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'], strength: 'must' },
      }],
    ]);
    const [puri, upma] = await db.components.bulkGet([pooriId, weekdayId]);
    // The occasion tags left after v16 are what v21 made tags of (v28 then drops the old list).
    const occasion = await occasionTags();
    expect(occasion.of(puri)).toEqual(['festive']);
    expect(occasion.of(upma)).toEqual([]);
    expect(rules.every((r) => RuleSpecSchema.safeParse(r.spec).success)).toBe(true);
    for (const c of await db.components.bulkGet([sambarId, rasamId, anyId, subziId, anySubziId, papadId])) {
      expect(c).not.toHaveProperty('compatible_base_category_ids');
      expect(c).not.toHaveProperty('compatible_base_types');
      expect(c).not.toHaveProperty('incompatible_curry_categories');
    }
  });

  it('v16 moves preferences and default behaviour into rules, converting what an earlier v15 left behind', async () => {
    db.close();
    await Dexie.delete('FoodPlannerDB');

    const v15 = new Dexie('FoodPlannerDB');
    v15.version(15).stores({ ...V13_STORES, rules: '++id, owner_component_id', notices: 'id' });
    await v15.open();
    const dish = (name: string, componentType: string, extra: object = {}) =>
      ({ name, componentType, dietary_tags: [], regional_tags: [], occasion_tags: [], created_at: '', ...extra });
    const [weekendId, mondayId, papadId, rasamId, ownedDaysId] = (await v15.table('components').bulkAdd([
      dish('Puri', 'base', { occasion_tags: ['weekend', 'festive'] }),
      // An earlier v15 left named days on dishes.
      dish('Upma', 'base', { occasion_tags: ['monday'] }),
      // An earlier v15 did not convert extras' curry clashes.
      dish('Papad', 'extra', { incompatible_curry_categories: ['soup'] }),
      dish('Rasam', 'curry'),
      dish('Poha', 'base', { occasion_tags: ['weekday'] }),
    ], { allKeys: true })) as number[];
    const owned = (id: number, name: string, spec: unknown) =>
      ({ name, enabled: true, created_at: '', owner_component_id: id, spec });
    await v15.table('rules').bulkAdd([
      owned(rasamId, 'Rasam: base pairing', { template: 'pairs_with', params: { match: is('id', rasamId), baseCategories: [], strength: 'must' } }),
      // Already owns a days rule: no second one is added.
      owned(ownedDaysId, 'Poha: specific days', { template: 'allowed_days', params: { match: is('id', ownedDaysId), days: ['monday'], strength: 'must' } }),
    ]);
    await v15.table('preferences').put({ id: 'prefs', extra_quantity_limits: { breakfast: 1, lunch: 4, dinner: 2 } });
    v15.close();

    await db.open();

    const rules = await db.rules.toArray();
    const ownedBy = (id: number) => rules.filter((r) => r.owner_component_id === id).map((r) => r.spec);
    expect(ownedBy(weekendId)).toEqual([{ template: 'allowed_days', params: { match: is('id', weekendId), days: ['saturday', 'sunday'], strength: 'must' } }]);
    expect(ownedBy(mondayId)).toEqual([{ template: 'allowed_days', params: { match: is('id', mondayId), days: ['monday'], strength: 'must' } }]);
    expect(ownedBy(papadId)).toEqual([expect.objectContaining({ template: 'avoid_with' })]);
    expect(ownedBy(rasamId)).toEqual([{ template: 'exclude', params: { match: is('id', rasamId), strength: 'must' } }]);
    expect(ownedBy(ownedDaysId)).toEqual([expect.objectContaining({ params: expect.objectContaining({ days: ['monday'] }) })]);

    // Extras limits come from the stored preferences; the other defaults are added alongside.
    const names = rules.map((r) => r.name);
    for (const r of defaultRules({ breakfast: 1, lunch: 4, dinner: 2 })) expect(names).toContain(r.name);
    expect(await db.preferences.count()).toBe(0);
    expect(rules.every((r) => RuleSpecSchema.safeParse(r.spec).success)).toBe(true);
    const occasion = await occasionTags();
    for (const c of await db.components.toArray()) {
      expect(occasion.of(c), c.name).toEqual(c.name === 'Puri' ? ['festive'] : []);
      expect(c).not.toHaveProperty('incompatible_curry_categories');
    }
  });

  it('v17 gives default rules a stable key, matching by name and leaving everything else alone', async () => {
    db.close();
    await Dexie.delete('FoodPlannerDB');

    const v16 = new Dexie('FoodPlannerDB');
    v16.version(16).stores({ ...V13_STORES, rules: '++id, owner_component_id', notices: 'id' });
    await v16.open();
    const stored = (name: string, extra: object = {}) => ({ name, enabled: true, created_at: '', spec: { template: 'exclude', params: { match: is('id', 1), strength: 'must' } }, ...extra });
    await v16.table('rules').bulkAdd([
      stored('A curry in every meal'),
      stored('Extras at lunch: at most 4'),
      stored('My own curry wish'),
      stored('Vary dishes across the week', { default_key: 'variety' }),
      stored('Sambar: base pairing', { owner_component_id: 3 }),
    ]);
    v16.close();

    await db.open();

    const rules = await db.rules.toArray();
    const keys = Object.fromEntries(rules.map((r) => [r.name, r.default_key]));
    // v17 keyed it, so v18 switched it off; v19 then keeps it as an ordinary rule, as it is not the original.
    expect(rules.find((r) => r.name === 'A curry in every meal')?.enabled).toBe(false);
    expect(rules.find((r) => r.name === 'My own curry wish')?.enabled).toBe(true);
    expect(keys).toEqual({
      'A curry in every meal': undefined,
      'Extras at lunch: at most 4': 'extras-limit-lunch',
      'My own curry wish': undefined,
      'Vary dishes across the week': 'variety',
      'Sambar: base pairing': undefined,
    });
  });

  it('v18 switches off the curry and subzi defaults and widens extras-only-when-asked to every side', async () => {
    db.close();
    await Dexie.delete('FoodPlannerDB');

    const v17 = new Dexie('FoodPlannerDB');
    v17.version(17).stores({ ...V13_STORES, rules: '++id, owner_component_id', notices: 'id' });
    await v17.open();
    const stored = (name: string, extra: object = {}) => ({ name, enabled: true, created_at: '', spec: { template: 'exclude', params: { match: is('id', 1), strength: 'must' } }, ...extra });
    await v17.table('rules').bulkAdd([
      stored('A curry in every meal', { default_key: 'want-curry' }),
      stored('My subzi wish', { default_key: 'want-subzi' }),
      stored('Extras only when a rule asks for them', { default_key: 'extras-only-when-asked' }),
      stored('Vary dishes across the week', { default_key: 'variety' }),
      stored('Always a curry', {}),
    ]);
    v17.close();

    await db.open();

    const byName = Object.fromEntries((await db.rules.toArray()).map((r) => [r.name, r]));
    expect(byName['A curry in every meal'].enabled).toBe(false);
    expect(byName['My subzi wish'].enabled).toBe(false);
    expect(byName['Vary dishes across the week'].enabled).toBe(true);
    expect(byName['Always a curry'].enabled).toBe(true);
    const sides = byName['Curries, subzis and extras only when a rule asks for them'];
    expect(sides).toMatchObject({ default_key: 'sides-only-when-asked', enabled: true, spec: { template: 'prefer' } });
    expect(byName['Extras only when a rule asks for them']).toBeUndefined();
  });

  it('v19 removes duplicate and retired rules and turns hand-written pairings into served-with links', async () => {
    db.close();
    await Dexie.delete('FoodPlannerDB');

    const v18 = new Dexie('FoodPlannerDB');
    v18.version(18).stores({
      categories: '++id, kind, name',
      components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, *dietary_tags, *regional_tags, *occasion_tags',
      meals: '++id, base_id, curry_id, subzi_id',
      meal_extras: '[meal_id+component_id], meal_id, component_id',
      rules: '++id, owner_component_id',
      saved_plans: '++id, week_start',
      preferences: 'id',
      active_plan: 'id',
      notices: 'id',
    });
    await v18.open();
    const [idli, dosa, sambar, chutney, aloo, papad, rasam, pickle] = [1, 2, 3, 4, 5, 6, 7, 8];
    const breakfastCat = 1;
    await v18.table('categories').add({ id: breakfastCat, kind: 'base', name: 'other', created_at: '' });
    await v18.table('components').bulkAdd([
      { id: idli, name: 'Idli', componentType: 'base', base_category_id: breakfastCat },
      { id: dosa, name: 'Dosa', componentType: 'base', base_category_id: breakfastCat },
      { id: sambar, name: 'Sambar', componentType: 'curry' },
      { id: chutney, name: 'Chutney', componentType: 'extra' },
      { id: aloo, name: 'Aloo', componentType: 'subzi' },
      { id: papad, name: 'Papad', componentType: 'extra' },
      { id: rasam, name: 'Rasam', componentType: 'curry' },
      { id: pickle, name: 'Pickle', componentType: 'extra' },
    ]);
    const want = (type: 'curry' | 'subzi') => ({ template: 'require', params: { match: is('componentType', type), strength: 'prefer', cost: 5 } });
    const pairing = (when: unknown, components: number[], extra: object = {}) =>
      ({ template: 'require_with', params: { when, components, extraCategories: [], strength: 'prefer', cost: 6, ...extra } });
    const rule = (id: number, name: string, spec: object, extra: object = {}) => ({ id, name, enabled: true, created_at: '', spec, ...extra });
    const handRule = { template: 'exclude', params: { match: is('id', papad), strength: 'must' } };
    const misfits = [
      rule(10, 'When sambar', pairing(is('id', sambar), [chutney])),
      rule(11, 'With extras', pairing(is('id', idli), [chutney], { extraCategories: [1] })),
      rule(12, 'Compound', pairing(all(is('componentType', 'base'), is('id', idli)), [chutney])),
      rule(18, 'Missing base', pairing(is('id', 99), [chutney])),
      rule(19, 'Missing category', pairing(is('base_category_id', 99), [chutney])),
    ];
    await v18.table('rules').bulkAdd([
      rule(1, 'Hand rule', handRule),
      rule(2, 'Hand rule', handRule),
      rule(3, 'A curry in every meal', want('curry'), { enabled: false, default_key: 'want-curry' }),
      rule(4, 'A subzi in every meal', want('subzi'), { enabled: false, default_key: 'want-subzi' }),
      rule(5, 'My curry wish', want('curry'), { enabled: false, default_key: 'want-curry' }),
      rule(6, 'A subzi in every meal', want('subzi'), { default_key: 'want-subzi' }),
      rule(7, 'Idli and dosa sides', pairing(oneOf('id', [idli, dosa]), [sambar, chutney], { scope: { meals: ['breakfast'] } })),
      rule(8, 'Papad with dosa', pairing(is('id', dosa), [papad]), { enabled: false }),
      rule(9, 'Rasam with other', pairing(is('base_category_id', breakfastCat), [rasam])),
      ...misfits,
      { id: 13, ...linkRule({ id: aloo, name: 'Aloo' }, { mode: 'serve', target: 'base_dish', values: [dosa] }), enabled: true, created_at: '' },
      // Sometimes, so merging it into Aloo's always link would make it a hard rule: it stays as it is.
      rule(14, 'Aloo with idli', pairing(is('id', idli), [aloo], { cost: 3 })),
      rule(20, 'Aloo with idli, always', pairing(is('id', idli), [aloo], { strength: 'must', cost: undefined })),
      { id: 15, ...linkRule({ id: pickle, name: 'Pickle' }, { mode: 'serve', target: 'base_dish', values: [idli], strength: 'moderately' }), enabled: true, created_at: '' },
      // Switched off, so merging it into Pickle's live link would switch it on: it stays as it is.
      rule(16, 'Pickle with dosa, off', pairing(is('id', dosa), [pickle]), { enabled: false }),
      // Sambar's new link holds at breakfast only, so this one keeps Sambar; Pickle merges.
      rule(17, 'Pickle and sambar with dosa', pairing(is('id', dosa), [pickle, sambar])),
    ]);
    v18.close();

    await db.open();

    const rules = await db.rules.toArray();
    const byId = new Map(rules.map((r) => [r.id, r]));
    expect(rules.filter((r) => r.name === 'Hand rule').map((r) => r.id)).toEqual([1]);
    expect([3, 4, 7, 8, 9, 20].filter((id) => byId.has(id))).toEqual([]);
    expect(rules.some((r) => r.default_key === 'want-curry' || r.default_key === 'want-subzi')).toBe(false);
    expect(byId.get(5)).toMatchObject({ name: 'My curry wish', enabled: false });
    expect(byId.get(6)).toMatchObject({ name: 'A subzi in every meal', enabled: true });
    // The misfits stay hand-written rules, which v24 then names by part and category.
    const today = (when: unknown, components: number[], extra: object = {}) =>
      ({ template: 'require_with', params: { when, components, categories: [], strength: 'prefer', cost: 6, ...extra } });
    expect(misfits.map((m) => byId.get(m.id))).toEqual([
      { ...misfits[0], spec: today(is('id', sambar), [chutney]) },
      { ...misfits[1], spec: today(is('id', idli), [chutney], { categories: [1] }) },
      { ...misfits[2], spec: today(all(is('part', PART.base), is('id', idli)), [chutney]) },
      { ...misfits[3], spec: today(is('id', 99), [chutney]) },
      { ...misfits[4], spec: today(is('category', 99), [chutney]) },
    ]);

    const owned = (id: number) => rules.filter((r) => r.owner_component_id === id);
    for (const dish of [sambar, chutney]) {
      expect(owned(dish)).toHaveLength(1);
      expect(owned(dish)[0].enabled).toBe(true);
      expect(newReadLink(owned(dish)[0], TODAY_PARTS)).toEqual({ mode: 'serve', target: { part: PART.base, kind: 'dish' }, values: [idli, dosa], strength: 'moderately', scope: { meals: ['breakfast'] } });
    }
    expect(owned(papad)).toHaveLength(1);
    expect(owned(papad)[0].enabled).toBe(false);
    expect(newReadLink(owned(papad)[0], TODAY_PARTS)).toMatchObject({ target: { part: PART.base, kind: 'dish' }, values: [dosa] });
    expect(owned(rasam)).toHaveLength(1);
    expect(newReadLink(owned(rasam)[0], TODAY_PARTS)).toMatchObject({ mode: 'serve', target: { part: PART.base, kind: 'category' }, values: [breakfastCat] });
    expect(owned(aloo).map((r) => r.id)).toEqual([13]);
    expect(newReadLink(owned(aloo)[0], TODAY_PARTS)).toEqual({ mode: 'serve', target: { part: PART.base, kind: 'dish' }, values: [dosa, idli], strength: 'always' });
    expect(byId.get(14)?.spec).toEqual(today(is('id', idli), [aloo], { cost: 3 }));
    expect(byId.get(16)).toMatchObject({ enabled: false, spec: today(is('id', dosa), [pickle]) });
    expect(byId.get(17)?.spec).toEqual(today(is('id', dosa), [sambar]));
    expect(owned(pickle).map((r) => r.id)).toEqual([15]);
    expect(newReadLink(owned(pickle)[0], TODAY_PARTS)).toMatchObject({ values: [idli, dosa], strength: 'moderately' });
    for (const r of rules) expect(RuleSpecSchema.safeParse(r.spec).success, r.name).toBe(true);
  });

  it('v20 merges a library seeded twice into one copy of each category and dish', async () => {
    db.close();
    await Dexie.delete('FoodPlannerDB');

    const v19 = new Dexie('FoodPlannerDB');
    v19.version(19).stores({ ...V13_STORES, rules: '++id, owner_component_id', notices: 'id' });
    await v19.open();
    const now = '';
    // Two copies of everything, as a double seed leaves it: categories 1-2 and 3-4, dishes 1-3 and 4-6.
    await v19.table('categories').bulkAdd([
      { id: 1, kind: 'base', name: 'rice-based', created_at: now }, { id: 2, kind: 'extra', name: 'condiment', created_at: now },
      { id: 3, kind: 'base', name: 'Rice-based', created_at: now }, { id: 4, kind: 'extra', name: 'condiment', created_at: now },
    ]);
    const dish = (id: number, name: string, componentType: string, extra: object = {}) =>
      ({ id, name, componentType, dietary_tags: [], regional_tags: [], occasion_tags: [], created_at: now, ...extra });
    await v19.table('components').bulkAdd([
      dish(1, 'Rice', 'base', { base_category_id: 1 }), dish(2, 'Sambar', 'curry'), dish(3, 'Pickle', 'extra', { extra_category_id: 2 }),
      dish(4, 'Rice', 'base', { base_category_id: 3 }), dish(5, 'Sambar', 'curry'), dish(6, 'Pickle', 'extra', { extra_category_id: 4 }),
    ]);
    const owned = (rule: ReturnType<typeof linkRule>, id: number) => ({ ...rule, id, enabled: true, created_at: now });
    await v19.table('rules').bulkAdd([
      owned(linkRule({ id: 2, name: 'Sambar' }, { mode: 'serve', target: 'base_dish', values: [1] }), 1),
      owned(linkRule({ id: 5, name: 'Sambar' }, { mode: 'serve', target: 'base_dish', values: [4] }), 2),
      owned(linkRule({ id: 6, name: 'Pickle' }, { mode: 'never', target: 'base_category', values: [3] }), 3),
      { id: 4, name: 'Rice at lunch', enabled: true, created_at: now, spec: { template: 'allowed_meals', params: { match: is('base_category_id', 1), meals: ['lunch'], strength: 'must' } } },
      { id: 5, name: 'Rice at lunch', enabled: true, created_at: now, spec: { template: 'allowed_meals', params: { match: is('base_category_id', 3), meals: ['lunch'], strength: 'must' } } },
      { id: 6, name: 'Condiment with rice', enabled: true, created_at: now, spec: { template: 'require_with', params: { when: oneOf('id', [1, 4]), components: [], extraCategories: [4], strength: 'must' } } },
    ]);
    await v19.table('active_plan').put({ id: 'current', updated_at: '2026-01-01T00:00:00.000Z', locks: {}, plan: { slots: [{ day: 'monday', meal_slot: 'lunch', base_id: 4, curry_id: 5, extra_ids: [3, 6] }] } });
    v19.close();

    await db.open();

    expect((await db.categories.toArray()).map((c) => c.id)).toEqual([1, 2]);
    // The base and extra category each kept dish points at, as v21 made its category of them.
    expect((await db.components.toArray()).map((c) => [c.id, c.category_id ?? null])).toEqual([[1, 1], [2, null], [3, 2]]);
    const rules = await db.rules.toArray();
    // The kept Sambar keeps its own served-with link; the copy's identical one is dropped.
    expect(rules.filter((r) => r.owner_component_id === 2).map((r) => newReadLink(r, TODAY_PARTS))).toEqual([{ mode: 'serve', target: { part: PART.base, kind: 'dish' }, values: [1], strength: 'always' }]);
    // The copy of Pickle had a link the kept one lacked: it moves over, pointing at the kept category.
    const pickle = rules.filter((r) => r.owner_component_id === 3);
    expect(pickle.map((r) => newReadLink(r, TODAY_PARTS))).toEqual([{ mode: 'never', target: { part: PART.base, kind: 'category' }, values: [1], strength: 'always' }]);
    expect(pickle[0].spec).toMatchObject({ params: { match: is('id', 3) } });
    expect(rules.filter((r) => r.owner_component_id === 5 || r.owner_component_id === 6)).toEqual([]);
    // Hand-written rules point at the kept ids, and the two that became identical are one.
    expect(rules.filter((r) => r.name === 'Rice at lunch')).toHaveLength(1);
    expect(rules.find((r) => r.name === 'Condiment with rice')?.spec).toMatchObject({ params: { when: oneOf('id', [1]), categories: [2] } });
    // v25 stores the plan by part.
    expect((await movedActivePlan())?.slots.slots[0].parts).toEqual({ [PART.base]: [1], [PART.curry]: [2], [PART.subzi]: [], [PART.extra]: [3] });
    expect(rules.every((r) => RuleSpecSchema.safeParse(r.spec).success)).toBe(true);
  });
});

const V20_STORES = {
  ...V13_STORES,
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, *dietary_tags, *regional_tags, *occasion_tags',
  rules: '++id, owner_component_id',
  notices: 'id',
};

describe('v21 parts and tag groups', () => {
  afterAll(() => db.close());

  it('gives an existing library its parts, categories and tags and leaves rules and plans alone', async () => {
    db.close();
    await Dexie.delete('FoodPlannerDB');

    const v20 = new Dexie('FoodPlannerDB');
    v20.version(20).stores(V20_STORES);
    await v20.open();
    const now = '2026-01-01T00:00:00.000Z';
    await v20.table('categories').bulkAdd([
      { id: 1, kind: 'base', name: 'rice-based', created_at: now },
      { id: 2, kind: 'base', name: 'bread-based', created_at: now },
      { id: 3, kind: 'base', name: 'other', created_at: now },
      { id: 4, kind: 'extra', name: 'liquid', created_at: now },
      { id: 5, kind: 'extra', name: 'crunchy', created_at: now },
    ]);
    const dish = (id: number, name: string, componentType: string, extra: object = {}) =>
      ({ id, name, componentType, dietary_tags: [], regional_tags: [], occasion_tags: [], created_at: now, ...extra });
    await v20.table('components').bulkAdd([
      dish(1, 'Rice', 'base', { base_category_id: 1, dietary_tags: ['veg', 'vegan'], regional_tags: ['south-indian'] }),
      dish(2, 'Chapati', 'base', { base_category_id: 2 }),
      dish(3, 'Sambar', 'curry', { curry_category: 'lentil', protein_tag: 'dal' }),
      dish(4, 'Mystery curry', 'curry'),
      dish(5, 'Aloo gobi', 'subzi', { occasion_tags: ['festive'] }),
      dish(6, 'Papad', 'extra', { extra_category_id: 5 }),
      dish(7, 'Palak paneer', 'curry', { curry_category: 'paneer' }),
    ]);
    const rules = [
      { id: 1, name: 'No papad', enabled: true, created_at: now, spec: { template: 'exclude', params: { match: is('id', 6), strength: 'must' } } },
      { id: 2, ...linkRule({ id: 3, name: 'Sambar' }, { mode: 'serve', target: 'base_dish', values: [1] }), enabled: true, created_at: now },
    ];
    await v20.table('rules').bulkAdd(rules);
    const plan = { slots: [{ day: 'monday', meal_slot: 'lunch', base_id: 1, curry_id: 3, extra_ids: [6] }] };
    await v20.table('active_plan').put({ id: 'current', updated_at: now, locks: { 'monday-lunch': true }, plan });
    await v20.table('saved_plans').add({ week_start: '2026-01-05', slots: plan, locks: { 'monday-lunch': true }, created_at: now });
    const before = {
      rules: await v20.table('rules').toArray(),
      active: await v20.table('active_plan').toArray(),
      saved: await v20.table('saved_plans').toArray(),
    };
    v20.close();

    await db.open();

    const parts = await db.parts.toArray();
    expect(parts.map((p) => [p.name, p.position, p.varied])).toEqual([['Base', 0, true], ['Curry', 1, true], ['Subzi', 2, true], ['Extras', 3, false]]);
    expect(new Set([...parts.map((p) => p.created_at), ...(await db.tag_groups.toArray()).map((g) => g.created_at)]).size).toBe(1);
    const [base, curry, subzi, extras] = parts.map((p) => p.id);
    const groups = await db.tag_groups.toArray();
    expect(groups.map((g) => [g.name, g.multiple, g.values.length > 0])).toEqual([
      ['Dietary', true, true], ['Protein', false, true], ['Region', true, true], ['Occasion', true, true],
    ]);

    const categories = await db.categories.toArray();
    expect(categories.filter((c) => c.id <= 5).map((c) => c.part_id)).toEqual([base, base, base, extras, extras]);
    const curryCategories = categories.filter((c) => c.part_id === curry);
    expect(curryCategories.map((c) => [c.name, c.part_id])).toEqual([['lentil', curry], ['paneer', curry]]);

    const dishes = await db.components.orderBy('id').toArray();
    expect(dishes.map((d) => [d.name, d.part_id, d.category_id])).toEqual([
      ['Rice', base, 1], ['Chapati', base, 2], ['Sambar', curry, curryCategories[0].id],
      ['Mystery curry', curry, undefined], ['Aloo gobi', subzi, undefined], ['Papad', extras, 5],
      ['Palak paneer', curry, curryCategories[1].id],
    ]);
    const [dietary, protein, region, occasion] = groups;
    const valueId = (g: (typeof groups)[number], name: string) => g.values.find((v) => v.name === name)!.id;
    expect(dishes[0].tags).toEqual({
      [dietary.id]: [valueId(dietary, 'veg'), valueId(dietary, 'vegan')], [protein.id]: [],
      [region.id]: [valueId(region, 'south-indian')], [occasion.id]: [],
    });
    expect(dishes[2].tags?.[protein.id]).toEqual([valueId(protein, 'dal')]);
    expect(dishes[4].tags?.[occasion.id]).toEqual([valueId(occasion, 'festive')]);

    // v22 adds the curry and subzi caps after them, and v24 names Sambar's link by part (both tested below).
    const sambarLink = newLinkRule({ id: 3, name: 'Sambar', part_id: curry }, { mode: 'serve', target: { part: base, kind: 'dish' }, values: [1] }, TODAY_PARTS);
    expect((await db.rules.toArray()).slice(0, before.rules.length)).toEqual([before.rules[0], { ...before.rules[1], spec: sambarLink.spec }]);
    // v25 then stores the plans by part; the old lock key named no role, so it is dropped (tested below).
    const byPart = { slots: [{ day: 'monday', meal_slot: 'lunch', parts: { [base]: [1], [curry]: [3], [subzi]: [], [extras]: [6] } }] };
    expect(await movedActivePlan()).toMatchObject({ slots: byPart, locks: {} });
    expect(await savedPlans()).toEqual([{ ...before.saved[0], slots: byPart, locks: {} }]);
  });

  it('gives an empty library its parts and tag groups and nothing else', async () => {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v20 = new Dexie('FoodPlannerDB');
    v20.version(20).stores(V20_STORES);
    await v20.open();
    v20.close();

    await db.open();

    expect((await db.parts.toArray()).map((p) => p.name)).toEqual(['Base', 'Curry', 'Subzi', 'Extras']);
    expect((await db.tag_groups.toArray()).map((g) => g.name)).toEqual(['Dietary', 'Protein', 'Region', 'Occasion']);
    expect(await db.categories.count()).toBe(0);
    expect(await db.components.count()).toBe(0);
  });
});

const V21_STORES = {
  ...V20_STORES,
  categories: '++id, kind, name, part_id',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, part_id, category_id, *dietary_tags, *regional_tags, *occasion_tags',
  parts: '++id',
  tag_groups: '++id',
};

describe('v22 one curry and one subzi per meal', () => {
  afterAll(() => db.close());
  const now = '2026-01-01T00:00:00.000Z';

  /** A v21 database with its parts, holding `components` and `rules`. */
  async function openV21(components: object[], rules: object[]) {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v21 = new Dexie('FoodPlannerDB');
    v21.version(21).stores(V21_STORES);
    await v21.open();
    await v21.table('parts').bulkAdd([
      { id: 1, name: 'Base', position: 0, varied: true, created_at: now },
      { id: 2, name: 'Curry', position: 1, varied: true, created_at: now },
      { id: 3, name: 'Subzi', position: 2, varied: true, created_at: now },
      { id: 4, name: 'Extras', position: 3, varied: false, created_at: now },
    ]);
    await v21.table('components').bulkAdd(components);
    await v21.table('rules').bulkAdd(rules);
    const before = await v21.table('rules').toArray();
    v21.close();
    return before;
  }

  it('adds the two rules once, enabled, after the stored rules, and leaves the stored rules alone', async () => {
    const dish = (id: number, name: string, componentType: string, part_id: number) =>
      ({ id, name, componentType, part_id, dietary_tags: [], regional_tags: [], occasion_tags: [], created_at: now });
    const before = await openV21(
      [dish(1, 'Rice', 'base', 1), dish(2, 'Sambar', 'curry', 2), dish(3, 'Aloo gobi', 'subzi', 3)],
      [
        ...defaultRules().map((r) => ({ ...r, enabled: true, created_at: now })),
        { ...linkRule({ id: 2, name: 'Sambar' }, { mode: 'serve', target: 'base_dish', values: [1] }), enabled: true, created_at: now },
        { name: 'No sambar', enabled: false, created_at: now, spec: { template: 'exclude', params: { match: is('id', 2), strength: 'must' } } },
      ],
    );

    await db.open();

    const rules = await db.rules.orderBy('id').toArray();
    // v22 leaves the stored rules alone; v24 then names their parts (the stock defaults become today's stock).
    const defaults = newDefaultRules(TODAY_PARTS);
    const sambarLink = newLinkRule({ id: 2, name: 'Sambar', part_id: PART.curry }, { mode: 'serve', target: { part: PART.base, kind: 'dish' }, values: [1] }, TODAY_PARTS);
    expect(rules.slice(0, before.length)).toEqual([
      ...defaults.map((d, i) => ({ ...before[i], spec: d.spec })),
      { ...before[defaults.length], spec: sambarLink.spec },
      before[defaults.length + 1],
    ]);
    const added = rules.slice(before.length);
    expect(added.map(({ name, spec, enabled }) => ({ name, spec, enabled }))).toEqual(newCapRules(TODAY_PARTS).map((r) => ({ ...r, enabled: true })));
    expect(added.map((r) => r.name)).toEqual(['At most one Curry per meal', 'At most one Subzi per meal']);
    expect(added.every((r) => r.default_key === undefined && r.owner_component_id === undefined)).toBe(true);
    expect(added.every((r) => RuleSpecSchema.safeParse(r.spec).success)).toBe(true);
  });

  it('adds nothing to a library that was never seeded (the seed adds them)', async () => {
    await openV21([], []);

    await db.open();

    expect(await db.rules.count()).toBe(0);
  });
});

const V22_STORES = V21_STORES;

describe('v23 converted parts keep who they are', () => {
  afterAll(() => db.close());
  const now = '2026-01-01T00:00:00.000Z';

  async function openV22(parts: object[], groups: object[]) {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v22 = new Dexie('FoodPlannerDB');
    v22.version(22).stores(V22_STORES);
    await v22.open();
    await v22.table('parts').bulkAdd(parts);
    await v22.table('tag_groups').bulkAdd(groups);
    v22.close();
  }

  const group = (id: number, name: string, position: number, multiple: boolean) =>
    ({ id, name, position, multiple, values: [{ id: 1, name: 'x' }], created_at: now });

  it('marks the four parts and four tag groups by their converted names, leaving other fields alone', async () => {
    await openV22(
      [
        { id: 1, name: 'Base', position: 0, varied: true, created_at: now },
        { id: 2, name: 'Curry', position: 1, varied: true, created_at: now },
        { id: 3, name: 'Subzi', position: 2, varied: true, created_at: now },
        { id: 4, name: 'Extras', position: 3, varied: false, created_at: now },
      ],
      [group(1, 'Dietary', 0, true), group(2, 'Protein', 1, false), group(3, 'Region', 2, true), group(4, 'Occasion', 3, true)],
    );

    await db.open();

    expect((await db.parts.toArray()).map((p) => [p.id, p.name, p.varied, p.legacy])).toEqual([
      [1, 'Base', true, 'base'], [2, 'Curry', true, 'curry'], [3, 'Subzi', true, 'subzi'], [4, 'Extras', false, 'extra'],
    ]);
    expect((await db.tag_groups.toArray()).map((g) => [g.id, g.name, g.legacy])).toEqual([
      [1, 'Dietary', 'dietary'], [2, 'Protein', 'protein'], [3, 'Region', 'regional'], [4, 'Occasion', 'occasion'],
    ]);
    expect(legacyPartIds(await db.parts.toArray())).toEqual({ base: 1, curry: 2, subzi: 3, extra: 4 });
  });

  it('a part renamed after the upgrade is still found, and the seed makes no fifth part', async () => {
    await openV22(
      [
        { id: 1, name: 'Base', position: 0, varied: true, created_at: now },
        { id: 2, name: 'Curry', position: 1, varied: true, created_at: now },
        { id: 3, name: 'Subzi', position: 2, varied: true, created_at: now },
        { id: 4, name: 'Extras', position: 3, varied: false, created_at: now },
      ],
      [group(1, 'Dietary', 0, true), group(2, 'Protein', 1, false), group(3, 'Region', 2, true), group(4, 'Occasion', 3, true)],
    );
    await db.open();
    await db.parts.update(1, { name: 'Mains' });

    expect(legacyPartIds(await db.parts.toArray()).base).toBe(1);
    await seedIndianLibrary();

    expect(await db.parts.count()).toBe(4);
    expect((await db.parts.get(1))?.name).toBe('Mains');
  });

  it('adds nothing to a library that was never seeded (the seed marks its own)', async () => {
    await openV22([], []);

    await db.open();

    expect(await db.parts.count()).toBe(0);
    expect(await db.tag_groups.count()).toBe(0);
  });
});

const V23_STORES = V22_STORES;

describe('v24 stored rules and links name parts', () => {
  afterAll(() => db.close());
  const now = '2026-01-01T00:00:00.000Z';
  const PARTS = [
    { id: 1, name: 'Base', position: 0, varied: true, legacy: 'base', created_at: now },
    { id: 2, name: 'Curry', position: 1, varied: true, legacy: 'curry', created_at: now },
    { id: 3, name: 'Subzi', position: 2, varied: true, legacy: 'subzi', created_at: now },
    { id: 4, name: 'Extras', position: 3, varied: false, legacy: 'extra', created_at: now },
  ];
  const CATEGORIES = [
    { id: 1, kind: 'base', name: 'rice-based', part_id: 1, created_at: now },
    { id: 2, kind: 'base', name: 'bread-based', part_id: 1, created_at: now },
    { id: 3, kind: 'extra', name: 'liquid', part_id: 4, created_at: now },
    { id: 4, kind: 'curry', name: 'lentil', part_id: 2, created_at: now },
  ];
  const dish = (id: number, name: string, componentType: string, more: object) =>
    ({ id, name, componentType, dietary_tags: [], regional_tags: [], occasion_tags: [], created_at: now, ...more });
  const COMPONENTS = [
    dish(10, 'Rice', 'base', { base_category_id: 1, part_id: 1, category_id: 1 }),
    dish(11, 'Sambar', 'curry', { curry_category: 'lentil', part_id: 2, category_id: 4 }),
    dish(13, 'Beans', 'subzi', { part_id: 3 }),
    dish(14, 'Papad', 'extra', { extra_category_id: 3, part_id: 4, category_id: 3 }),
    // Saved by a path that gave it no part (Review Focus 2): its type places it.
    dish(15, 'Pickle', 'extra', {}),
  ];
  const rice = { id: 10, name: 'Rice' }, sambar = { id: 11, name: 'Sambar' }, papad = { id: 14, name: 'Papad' }, pickle = { id: 15, name: 'Pickle' };
  const NEW_PARTS = PARTS.map(({ id, name, varied, legacy }) => ({ id, name, varied, legacy: legacy as 'base' }));
  const cut = (id: number, name: string) => ({ id, name, part_id: (COMPONENTS.find((c) => c.id === id) as { part_id?: number }).part_id ?? 4 });

  async function openV23(rules: object[]) {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v23 = new Dexie('FoodPlannerDB');
    v23.version(23).stores(V23_STORES);
    await v23.open();
    await v23.table('parts').bulkAdd(PARTS);
    await v23.table('categories').bulkAdd(CATEGORIES);
    await v23.table('components').bulkAdd(COMPONENTS);
    await v23.table('rules').bulkAdd(rules);
    const before = await v23.table('rules').toArray() as RuleRecord[];
    v23.close();
    return before;
  }

  const stored = (r: object, enabled = true) => ({ enabled, created_at: now, ...r });
  // Each old rule, what today's builders write for it, and how Stage 2 described it.
  const ROWS: [object, unknown, string][] = [
    ...defaultRules().map((r): [object, unknown, string] => [stored(r), newDefaultRules(NEW_PARTS).find((d) => d.default_key === r.default_key)!.spec, STAGE2_TEXT[r.default_key]]),
    ...capRules().map((r, i): [object, unknown, string] => [stored(r), newCapRules(NEW_PARTS)[i].spec, ['Curries: at most 1 per meal', 'Subzis: at most 1 per meal'][i]]),
    [stored({ name: 'No subzi with bread', spec: { template: 'skip_when', params: { when: is('base_category_id', 2), skip: ['subzi'], strength: 'prefer' } } }),
      { template: 'skip_when', params: { when: is('category', 2), skip: [3], strength: 'prefer' } }, 'With dishes in the bread-based category, no subzis (preferred)'],
    [stored({ name: 'No egg curries', spec: { template: 'only_allow', params: { match: not(oneOf('curry_category', ['egg'])), roles: ['curry'], strength: 'must' } } }, false),
      { template: 'only_allow', params: { match: not(oneOf('category', [5])), parts: [2], strength: 'must' } }, 'Curries: only dishes that are not egg'],
    [stored(linkRule(rice, { mode: 'comes', target: 'extra_dish', values: [14], when: { curry: [11] } })),
      newLinkRule(cut(10, 'Rice'), { mode: 'comes', target: { part: 4, kind: 'dish' }, values: [14], when: { 2: [11] } }, NEW_PARTS).spec, 'With Rice, also Papad when the curry is Sambar'],
    [stored(linkRule(sambar, { mode: 'serve', target: 'base_dish', values: [10] })),
      newLinkRule(cut(11, 'Sambar'), { mode: 'serve', target: { part: 1, kind: 'dish' }, values: [10] }, NEW_PARTS).spec, 'With Rice, also include Sambar'],
    [stored(pairingRule(sambar, [1])),
      newPairingRule(cut(11, 'Sambar'), [1], NEW_PARTS).spec, 'Sambar only with rice-based bases'],
    [stored(linkRule(rice, { mode: 'comes', target: 'extra_dish', values: [999] })),
      newLinkRule(cut(10, 'Rice'), { mode: 'comes', target: { part: 4, kind: 'dish' }, values: [999] }, NEW_PARTS).spec, 'With Rice, also component #999'],
    [stored({ name: 'Liquid with rice', spec: { template: 'require_with', params: { when: is('base_category_id', 1), components: [], extraCategories: [3], strength: 'must' } } }),
      { template: 'require_with', params: { when: is('category', 1), components: [], categories: [3], strength: 'must' } }, 'With dishes in the rice-based category, also include an extra from liquid'],
    // Upward "comes with" links: the extra is added when the curry is in the meal.
    [stored(linkRule(papad, { mode: 'comes', target: 'curry_dish', values: [11] })),
      newLinkRule(cut(14, 'Papad'), { mode: 'serve', target: { part: 2, kind: 'dish' }, values: [11] }, NEW_PARTS).spec, 'With Sambar, also include Papad'],
    [stored(linkRule(pickle, { mode: 'comes', target: 'curry_dish', values: [11], strength: 'usually' })),
      newLinkRule(cut(15, 'Pickle'), { mode: 'serve', target: { part: 2, kind: 'dish' }, values: [11], strength: 'usually' }, NEW_PARTS).spec, 'With Sambar, also include Pickle (preferred)'],
  ];
  const FLIPPED = 2;

  it('converts every rule to the shape today\'s builders write, keeping its identity, and every rule reads', async () => {
    const before = await openV23(ROWS.map(([row]) => row));

    await db.open();

    const rules = await db.rules.orderBy('id').toArray();
    expect(rules.map(({ id, name, enabled, default_key, owner_component_id, created_at }) => ({ id, name, enabled, default_key, owner_component_id, created_at })))
      .toEqual(before.map(({ id, name, enabled, default_key, owner_component_id, created_at }) => ({ id, name, enabled, default_key, owner_component_id, created_at })));
    expect(rules.map((r) => r.spec)).toEqual(ROWS.map(([, spec]) => spec));
    for (const r of rules) expect(RuleSpecSchema.safeParse(r.spec).success, r.name).toBe(true);
  });

  it('describes each rule as before, but for the flipped links, which read "added when … is in the meal"', async () => {
    await openV23(ROWS.map(([row]) => row));
    await db.open();

    const rules = await db.rules.orderBy('id').toArray();
    const names = libraryNames({ dishes: await db.components.toArray(), categories: await db.categories.toArray(), parts: NEW_PARTS });
    for (const [i, r] of rules.slice(0, -FLIPPED).entries()) expect(describeSpec(parseSpecOrThrow(r.spec), names), r.name).toBe(ROWS[i][2]);
    const flipped = rules.slice(-FLIPPED);
    expect(flipped.map((r) => describeLink(names.component!(r.owner_component_id!)!, newReadLink(r, NEW_PARTS)!, names))).toEqual([
      'Papad is always added when Sambar is in the meal',
      'Pickle is usually added when Sambar is in the meal',
    ]);
    // Every owned link reads back as a link.
    for (const r of rules.filter((x) => x.owner_component_id !== undefined)) expect(newReadLink(r, NEW_PARTS), r.name).toBeDefined();
  });

  it('gives a curry type a rule names but no dish uses its Curry category, as v21 named them', async () => {
    await openV23(ROWS.map(([row]) => row));
    await db.open();

    // v24 adds it with the curry kind, which v29 strips (the part says the same).
    expect((await db.categories.toArray()).filter((c) => c.id > 4)).toEqual([{ id: 5, name: 'egg', part_id: 2, created_at: expect.any(String) }]);
  });

  it('a link to a deleted dish is still skipped and named by compileRules', async () => {
    await openV23(ROWS.map(([row]) => row));
    await db.open();

    const rules = await db.rules.toArray();
    const known = {
      components: new Set((await db.components.toArray()).map((c) => c.id)),
      categories: new Set((await db.categories.toArray()).map((c) => c.id)),
      parts: new Set(PARTS.map((p) => p.id)),
      partOf: new Map<number, number>(),
    };
    const { issues } = compileRules(rules, known, { list: NEW_PARTS, legacy: legacyPartIds(NEW_PARTS) });
    expect(issues.map((x) => x.message)).toEqual(['refers to component #999, which no longer exists']);
  });

  it('a link to a deleted category is kept and named by compileRules', async () => {
    const old = linkRule(rice, { mode: 'comes', target: 'extra_category', values: [777] });
    const link = stored(old);
    await openV23([link]);
    await db.open();

    const rules = await db.rules.toArray();
    expect(rules).toHaveLength(1);
    expect(rules[0].name).toBe(old.name);
    const known = {
      components: new Set((await db.components.toArray()).map((c) => c.id)),
      categories: new Set((await db.categories.toArray()).map((c) => c.id)),
      parts: new Set(PARTS.map((p) => p.id)),
      partOf: new Map<number, number>(),
    };
    const { issues } = compileRules(rules, known, { list: NEW_PARTS, legacy: legacyPartIds(NEW_PARTS) });
    expect(issues.map((x) => x.message)).toEqual(['refers to category #777, which no longer exists']);
  });

  it('leaves a library without its parts alone', async () => {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v23 = new Dexie('FoodPlannerDB');
    v23.version(23).stores(V23_STORES);
    await v23.open();
    await v23.table('rules').bulkAdd(capRules().map((r) => stored(r)));
    const before = await v23.table('rules').toArray();
    v23.close();

    await db.open();

    expect(await db.rules.toArray()).toEqual(before);
  });
});

const V24_STORES = V23_STORES;

describe('v25 plans stored by part, locks by dish, every dish has a part', () => {
  afterAll(() => db.close());
  const now = '2026-01-01T00:00:00.000Z';
  const PARTS = [
    { id: 1, name: 'Mains', position: 0, varied: true, legacy: 'base', created_at: now },
    { id: 2, name: 'Curry', position: 1, varied: true, legacy: 'curry', created_at: now },
    { id: 3, name: 'Subzi', position: 2, varied: true, legacy: 'subzi', created_at: now },
    { id: 4, name: 'Extras', position: 3, varied: false, legacy: 'extra', created_at: now },
  ];
  const GROUPS = CONVERTED_TAG_GROUP_KEYS.map((k, i) => {
    const { name, position, multiple, values } = CONVERTED_TAG_GROUPS[k];
    return { id: i + 1, name, position, multiple, values: values.map((v, j) => ({ id: j + 1, name: v })), legacy: k, created_at: now };
  });
  const CATEGORIES = [
    { id: 1, kind: 'base', name: 'rice-based', part_id: 1, created_at: now },
    { id: 2, kind: 'extra', name: 'liquid', part_id: 4, created_at: now },
    { id: 3, kind: 'curry', name: 'lentil', part_id: 2, created_at: now },
  ];
  const dish = (id: number, name: string, componentType: string, more: object) =>
    ({ id, name, componentType, dietary_tags: [], regional_tags: [], occasion_tags: [], created_at: now, ...more });
  const COMPONENTS = [
    dish(10, 'Rice', 'base', { base_category_id: 1, part_id: 1, category_id: 1, tags: { 1: [1] } }),
    // Saved by a path that gave it no part: v25 derives its part, category and tags.
    dish(11, 'Dal tadka', 'curry', { curry_category: 'lentil', dietary_tags: ['veg'], protein_tag: 'dal', regional_tags: ['north-indian'] }),
    dish(12, 'Beans poriyal', 'subzi', { part_id: 3, tags: {} }),
    dish(13, 'Rasam', 'extra', { extra_category_id: 2, part_id: 4, category_id: 2, tags: {} }),
    dish(14, 'Papad', 'extra', { part_id: 4, tags: {} }),
  ];
  const slot = (day: string, meal_slot: string, more: object) => ({ day, meal_slot, extra_ids: [], ...more });
  const WEEK = { slots: [
    slot('monday', 'lunch', { base_id: 10, curry_id: 11, extra_ids: [13, 14] }),
    slot('monday', 'dinner', { base_id: 10, subzi_id: 12 }),
  ] };
  const OTHER_WEEK = { slots: [slot('tuesday', 'breakfast', { base_id: 10, extra_ids: [14] })] };
  const ROLE_LOCKS = {
    'monday-lunch-base': true, 'monday-lunch-curry': true, 'monday-lunch-extras': true,
    // No curry at dinner: the lock has no dish to hold. A false entry is no lock.
    'monday-dinner-curry': true, 'monday-dinner-subzi': false,
  };

  async function openV24(fill: (v24: Dexie) => Promise<void>) {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v24 = new Dexie('FoodPlannerDB');
    v24.version(24).stores(V24_STORES);
    await v24.open();
    await fill(v24);
    v24.close();
  }

  async function openRealistic() {
    await openV24(async (v24) => {
      await v24.table('parts').bulkAdd(PARTS);
      await v24.table('tag_groups').bulkAdd(GROUPS);
      await v24.table('categories').bulkAdd(CATEGORIES);
      await v24.table('components').bulkAdd(COMPONENTS);
      await v24.table('active_plan').put({ id: 'current', updated_at: now, plan: WEEK, locks: ROLE_LOCKS });
      await v24.table('saved_plans').bulkAdd([
        { id: 1, week_start: '2026-01-05', slots: WEEK, locks: ROLE_LOCKS, created_at: now },
        { id: 2, week_start: '2026-01-12', slots: OTHER_WEEK, locks: { 'tuesday-breakfast-extras': true }, created_at: now },
      ]);
    });
    await db.open();
  }

  const WEEK_BY_PART = { slots: [
    { day: 'monday', meal_slot: 'lunch', parts: { 1: [10], 2: [11], 3: [], 4: [13, 14] } },
    { day: 'monday', meal_slot: 'dinner', parts: { 1: [10], 2: [], 3: [12], 4: [] } },
  ] };

  it('stores the current plan by part and its locks by dish', async () => {
    await openRealistic();

    expect(await movedActivePlan()).toMatchObject({
      created_at: now, slots: WEEK_BY_PART, locks: { 'monday-lunch': [10, 11, 13, 14] },
    });
  });

  it('converts every saved week, whose plan is at .slots.slots', async () => {
    await openRealistic();

    expect(await savedPlans()).toEqual([
      { id: 1, week_start: '2026-01-05', slots: WEEK_BY_PART, locks: { 'monday-lunch': [10, 11, 13, 14] }, created_at: now },
      { id: 2, week_start: '2026-01-12', slots: { slots: [{ day: 'tuesday', meal_slot: 'breakfast', parts: { 1: [10], 2: [], 3: [], 4: [14] } }] },
        locks: { 'tuesday-breakfast': [14] }, created_at: now },
    ]);
  });

  it('gives a dish with no part its part, category and tags, and leaves the others alone', async () => {
    await openRealistic();

    const dishes = await dishesBeforeV31();
    const valueId = (k: (typeof CONVERTED_TAG_GROUP_KEYS)[number], name: string) => CONVERTED_TAG_GROUPS[k].values.indexOf(name as never) + 1;
    const group = (k: (typeof CONVERTED_TAG_GROUP_KEYS)[number]) => CONVERTED_TAG_GROUP_KEYS.indexOf(k) + 1;
    // v28 then drops the old fields every dish was stored with.
    const withoutOld = (c: object) => Object.fromEntries(Object.entries(c).filter(([k]) => !(OLD_DISH_KEYS as readonly string[]).includes(k)));
    expect(dishes[1]).toEqual({
      ...withoutOld(COMPONENTS[1]), part_id: 2, category_id: 3,
      tags: { [group('dietary')]: [valueId('dietary', 'veg')], [group('protein')]: [valueId('protein', 'dal')], [group('regional')]: [valueId('regional', 'north-indian')], [group('occasion')]: [] },
    });
    expect([dishes[0], ...dishes.slice(2)]).toEqual([COMPONENTS[0], ...COMPONENTS.slice(2)].map(withoutOld));
  });

  it('opens a never-seeded database with no plans unchanged', async () => {
    await openV24(async () => {});

    await db.open();

    expect(await db.parts.count()).toBe(0);
    expect(await db.components.count()).toBe(0);
    expect(await db.saved_plans.count()).toBe(0);
  });
});

// v25 changed no stores, so v25 has v24's.
const V25_STORES = V24_STORES;

describe('v26 saved meals stored by part, the extras folded in', () => {
  // v29 drops the meals table, so these open a v25 database at v26 only, through a handle that declares no later version.
  let v26: Dexie | undefined;
  afterEach(() => { v26?.close(); v26 = undefined; });
  afterAll(() => db.close());
  const now = '2026-01-01T00:00:00.000Z';
  const PARTS = [
    { id: 1, name: 'Mains', position: 0, varied: true, legacy: 'base', created_at: now },
    { id: 2, name: 'Curry', position: 1, varied: true, legacy: 'curry', created_at: now },
    { id: 3, name: 'Subzi', position: 2, varied: true, legacy: 'subzi', created_at: now },
    { id: 4, name: 'Extras', position: 3, varied: false, legacy: 'extra', created_at: now },
  ];
  const dish = (id: number, name: string, componentType: string, part_id: number) =>
    ({ id, name, componentType, part_id, tags: {}, dietary_tags: [], regional_tags: [], occasion_tags: [], created_at: now });
  const COMPONENTS = [dish(10, 'Rice', 'base', 1), dish(11, 'Dal', 'curry', 2), dish(12, 'Beans', 'subzi', 3), dish(13, 'Rasam', 'extra', 4), dish(14, 'Papad', 'extra', 4)];
  const MEALS = [
    { id: 1, name: 'Sunday lunch', base_id: 10, curry_id: 11, subzi_id: 12, created_at: now },
    { id: 2, base_id: 10, created_at: now },
    { id: 3, name: 'Plain', base_id: 10, created_at: now },
  ];
  // 999 is a deleted dish.
  const EXTRAS = [{ meal_id: 1, component_id: 13 }, { meal_id: 1, component_id: 999 }, { meal_id: 2, component_id: 14 }, { meal_id: 2, component_id: 13 }];

  async function openV25(fill: (v25: Dexie) => Promise<void>) {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v25 = new Dexie('FoodPlannerDB');
    v25.version(25).stores(V25_STORES);
    await v25.open();
    await fill(v25);
    v25.close();
  }
  /** Opens the database at v26, running only the v26 upgrade over the v25 rows. */
  async function openAtV26(): Promise<Dexie> {
    v26?.close();
    v26 = new Dexie('FoodPlannerDB');
    v26.version(25).stores(V25_STORES);
    v26.version(26).stores(V26_STORES).upgrade(upgradeSavedMealsV26);
    await v26.open();
    return v26;
  }
  const meals = (d: Dexie) => d.table('meals').orderBy('id').toArray();
  const openRealistic = async () => {
    await openV25(async (v25) => {
      await v25.table('parts').bulkAdd(PARTS);
      await v25.table('components').bulkAdd(COMPONENTS);
      await v25.table('meals').bulkAdd(MEALS);
      await v25.table('meal_extras').bulkAdd(EXTRAS);
    });
    return openAtV26();
  };

  const BY_PART = [
    { id: 1, name: 'Sunday lunch', parts: { 1: [10], 2: [11], 3: [12], 4: [13] }, created_at: now },
    { id: 2, parts: { 1: [10], 4: [13, 14] }, created_at: now },
    { id: 3, name: 'Plain', parts: { 1: [10] }, created_at: now },
  ];

  it('keys each meal by part id, folds in the extras and drops an extra whose dish was deleted', async () => {
    const d = await openRealistic();

    expect(await meals(d)).toEqual(BY_PART);
    expect(d.backendDB().objectStoreNames.contains('meal_extras')).toBe(false);
  });

  it('changes nothing on a second open', async () => {
    await openRealistic();

    const d = await openAtV26();

    expect(await meals(d)).toEqual(BY_PART);
  });

  it('keeps every dish under its own part when a converted part was deleted', async () => {
    await openV25(async (v25) => {
      await v25.table('parts').bulkAdd(PARTS.filter((p) => p.legacy !== 'curry'));
      await v25.table('components').bulkAdd(COMPONENTS);
      await v25.table('meals').bulkAdd(MEALS);
      await v25.table('meal_extras').bulkAdd(EXTRAS);
    });

    const d = await openAtV26();

    expect(await meals(d)).toEqual(BY_PART);
  });

  it('puts a dish moved to another part under that part', async () => {
    await openV25(async (v25) => {
      await v25.table('parts').bulkAdd(PARTS);
      await v25.table('components').bulkAdd(COMPONENTS.map((c) => (c.id === 11 ? { ...c, part_id: 4 } : c)));
      await v25.table('meals').bulkAdd(MEALS);
      await v25.table('meal_extras').bulkAdd(EXTRAS);
    });

    const d = await openAtV26();

    expect((await d.table('meals').get(1))!.parts).toEqual({ 1: [10], 3: [12], 4: [11, 13] });
  });

  it('puts a dish saved without a part under the part for its type', async () => {
    await openV25(async (v25) => {
      await v25.table('parts').bulkAdd(PARTS);
      await v25.table('components').bulkAdd(COMPONENTS.map((c) => (c.id === 10 ? { ...c, part_id: undefined } : c)));
      await v25.table('meals').bulkAdd(MEALS);
      await v25.table('meal_extras').bulkAdd(EXTRAS);
    });

    const d = await openAtV26();

    expect(await meals(d)).toEqual(BY_PART);
  });

  it('drops a dish with no part and no part for its type, keeping the others', async () => {
    await openV25(async (v25) => {
      await v25.table('parts').bulkAdd(PARTS.filter((p) => p.legacy !== 'base'));
      await v25.table('components').bulkAdd(COMPONENTS.map((c) => (c.id === 10 ? { ...c, part_id: undefined } : c)));
      await v25.table('meals').bulkAdd(MEALS);
      await v25.table('meal_extras').bulkAdd(EXTRAS);
    });

    const d = await openAtV26();

    expect((await d.table('meals').get(1))!.parts).toEqual({ 2: [11], 3: [12], 4: [13] });
  });

  it('opens a never-seeded database with no meals unchanged', async () => {
    await openV25(async () => {});

    const d = await openAtV26();

    expect(await d.table('meals').count()).toBe(0);
  });
});

// v26 stores: saved meals by part, no `meal_extras`.
const V26_STORES = { ...V25_STORES, meals: '++id', meal_extras: null };

describe('v27 stored rules match tags instead of the old tag fields', () => {
  afterAll(() => db.close());
  const now = '2026-01-01T00:00:00.000Z';
  const PARTS = [
    { id: 1, name: 'Base', position: 0, varied: true, legacy: 'base', created_at: now },
    { id: 2, name: 'Curry', position: 1, varied: true, legacy: 'curry', created_at: now },
  ];
  // Group ids differ from value ids so a mix-up shows; value id k is the k-th entry of the old list.
  const GROUP_ID = { dietary: 21, protein: 22, regional: 23, occasion: 24 } as const;
  const GROUPS = CONVERTED_TAG_GROUP_KEYS.map((k) => ({
    id: GROUP_ID[k], name: CONVERTED_TAG_GROUPS[k].name, position: CONVERTED_TAG_GROUPS[k].position, multiple: CONVERTED_TAG_GROUPS[k].multiple,
    legacy: k, values: CONVERTED_TAG_GROUPS[k].values.map((name, i) => ({ id: i + 1, name })), created_at: now,
  }));
  const idOf = (k: keyof typeof GROUP_ID, name: string) => (CONVERTED_TAG_GROUPS[k].values as readonly string[]).indexOf(name) + 1;
  const dish = (id: number, dietary: string[], protein: string | undefined, regional: string[], occasion: string[]) => ({
    id, name: `Dish ${id}`, componentType: 'curry', part_id: 2, created_at: now,
    dietary_tags: dietary, ...(protein && { protein_tag: protein }), regional_tags: regional, occasion_tags: occasion,
    tags: {
      [GROUP_ID.dietary]: dietary.map((n) => idOf('dietary', n)),
      [GROUP_ID.protein]: protein ? [idOf('protein', protein)] : [],
      [GROUP_ID.regional]: regional.map((n) => idOf('regional', n)),
      [GROUP_ID.occasion]: occasion.map((n) => idOf('occasion', n)),
    },
  });
  const COMPONENTS = [
    dish(10, ['veg'], 'dal', ['south-indian'], []),
    dish(11, ['non-veg'], 'egg', ['north-indian'], ['festive']),
    dish(12, ['non-veg'], 'fish', ['coastal-konkan', 'south-indian'], []),
    dish(13, ['veg', 'jain'], 'none', ['pan-indian'], ['fasting']),
    dish(14, ['vegan', 'veg'], undefined, [], ['fasting', 'festive']),
    dish(15, ['eggetarian'], 'egg', ['north-indian'], []),
    dish(16, [], 'chicken', [], []),
  ];
  const stored = (name: string, spec: object, more: object = {}) => ({ name, enabled: true, created_at: now, spec, ...more });
  const rule = (name: string, template: string, params: object, more?: object) => stored(name, { template, params: { strength: 'must', ...params } }, more);
  const leaf = (field: string, op: string, value: unknown) => ({ field, op, value }) as unknown as Matcher;

  const OLD = [
    rule('Veg only', 'only_allow', { match: all(is('dietary_tags', 'veg'), not(oneOf('regional_tags', ['south-indian', 'coastal-konkan']))), parts: [2] }),
    rule('Protein', 'only_allow', { match: { any: [leaf('protein_tag', 'eq', 'egg'), leaf('protein_tag', 'in', ['fish', 'chicken']), leaf('protein_tag', 'neq', 'none')] }, parts: [2] }),
    rule('Both dietary', 'skip_when', { when: leaf('dietary_tags', 'hasAll', ['veg', 'jain']), skip: [2] }),
    rule('Fasting', 'skip_when', { when: not(not(is('occasion_tags', 'fasting'))), skip: [2], strength: 'prefer' }),
    // A link's condition, and a dish's own (owned) rules.
    rule('Raita with vegan', 'require_with', { when: leaf('dietary_tags', 'hasAny', ['vegan', 'jain']), components: [10], categories: [] }),
    rule('Owned comes with', 'comes_with', { match: is('id', 10), of: all(is('part', 2), is('regional_tags', 'north-indian'), leaf('protein_tag', 'neq', 'egg')) }, { owner_component_id: 10 }),
    rule('Owned avoid', 'avoid_with', { match: is('id', 11), with: oneOf('occasion_tags', ['fasting', 'festive']) }, { owner_component_id: 11 }),
    // Untouched: no old tag leaf (a spec key order the rewrite must not disturb).
    rule('Frequent', 'only_allow', { parts: [2], match: is('id', 10) }),
    stored('No repeat', { template: 'no_repeat', params: { match: { all: [] }, within: 'week', strength: 'prefer', cost: 2 } }),
  ];
  // A corrupt leaf (two values where has takes one) cannot be mapped: the rule stays as it was, and is reported. A value
  // outside the old list alone no longer is one: its value is added to the group (see the off-list tests below).
  const UNMAPPABLE = rule('Spicy', 'only_allow', { match: all(is('dietary_tags', 'veg'), leaf('dietary_tags', 'has', ['spicy', 'hot'])), parts: [2] });

  async function openV26(rules: object[], opts: { groups?: object[]; version?: 24 | 25 | 26 } = {}) {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v = new Dexie('FoodPlannerDB');
    const version = opts.version ?? 26;
    v.version(version).stores(version === 26 ? V26_STORES : V25_STORES);
    await v.open();
    await v.table('parts').bulkAdd(PARTS);
    await v.table('tag_groups').bulkAdd(opts.groups ?? GROUPS);
    await v.table('components').bulkAdd(COMPONENTS);
    await v.table('rules').bulkAdd(rules);
    const before = await v.table('rules').toArray() as RuleRecord[];
    v.close();
    return before;
  }

  const MATCHER_KEYS = ['match', 'when', 'of', 'with'];
  const matchersOf = (r: RuleRecord) => Object.entries((r.spec as { params: Record<string, unknown> }).params).filter(([k]) => MATCHER_KEYS.includes(k)) as [string, Matcher][];
  const FIELD_NAMES = (m: Matcher) => [...matcherFields(m)];
  // Dishes have no old tag fields since v28, so the planner's matcher reads none: the old leaves are read here off the
  // fixture's dishes, as the matcher read them when v27 ran.
  type Dish = (typeof COMPONENTS)[number];
  const OLD_READ: Record<string, (c: Dish) => unknown> = {
    dietary_tags: (c) => c.dietary_tags, protein_tag: (c) => c.protein_tag, regional_tags: (c) => c.regional_tags, occasion_tags: (c) => c.occasion_tags,
  };
  const test = (m: Matcher, c: Dish): boolean => {
    if ('all' in m) return m.all.every((x) => test(x, c));
    if ('any' in m) return m.any.some((x) => test(x, c));
    if ('not' in m) return !test(m.not, c);
    const read = OLD_READ[m.field];
    if (!read) return compileMatcher(m)({ c: c as unknown as ComponentLike, part: 2, day: 'monday', meal: 'lunch' });
    const v = read(c);
    const list = (v as unknown[] | undefined) ?? [];
    const values = m.value as unknown as unknown[];
    switch (m.op) {
      case 'eq': return v === m.value;
      case 'neq': return v !== m.value;
      case 'in': return values.includes(v);
      case 'has': return list.includes(m.value);
      case 'hasAny': return values.some((x) => list.includes(x));
      case 'hasAll': return values.every((x) => list.includes(x));
    }
  };
  const matched = (m: Matcher) => COMPONENTS.filter((c) => test(m, c)).map((c) => c.id);

  it('rewrites each old tag leaf to tags, in all, any, not, a link and an owned rule, and the same dishes match', async () => {
    const before = await openV26(OLD);
    const had = before.map((r) => matchersOf(r).map(([k, m]) => [k, matched(m)]));

    await db.open();

    const after = await db.rules.orderBy('id').toArray();
    // Every rule with an old tag leaf now matches through tags; the others are byte-identical.
    for (const [i, r] of after.entries()) {
      const oldFields = matchersOf(before[i]).flatMap(([, m]) => FIELD_NAMES(m)).filter((f) => ['dietary_tags', 'protein_tag', 'regional_tags', 'occasion_tags'].includes(f));
      if (oldFields.length === 0) {
        expect(JSON.stringify(r), r.name).toBe(JSON.stringify(before[i]));
        continue;
      }
      expect(matchersOf(r).flatMap(([, m]) => FIELD_NAMES(m)).filter((f) => ['dietary_tags', 'protein_tag', 'regional_tags', 'occasion_tags'].includes(f)), r.name).toEqual([]);
      expect(RuleSpecSchema.safeParse(r.spec).success, r.name).toBe(true);
      expect(r.name).toBe(before[i].name);
      expect(r.owner_component_id).toBe(before[i].owner_component_id);
      expect(matchersOf(r).map(([k, m]) => [k, matched(m)]), r.name).toEqual(had[i]);
    }
    expect(after.filter((r) => matchersOf(r).some(([, m]) => FIELD_NAMES(m).includes('tags'))).map((r) => r.name))
      .toEqual(['Veg only', 'Protein', 'Both dietary', 'Fasting', 'Raita with vegan', 'Owned comes with', 'Owned avoid']);
    // Group 21 is dietary, value 1 is veg.
    expect(matchersOf(after[2] as RuleRecord)[0][1]).toEqual({ field: 'tags', op: 'hasAll', value: ['21:1', '21:4'] });
    expect(matchersOf(after[1] as RuleRecord)[0][1]).toEqual({
      any: [leaf('tags', 'has', '22:4'), leaf('tags', 'hasAny', ['22:1', '22:2']), { not: leaf('tags', 'has', '22:7') }],
    });
  });

  it('leaves a rule with a value it cannot map as it was, and reports it, never dropping the value', async () => {
    const before = await openV26([...OLD, UNMAPPABLE]);

    await db.open();

    const spicy = (await db.rules.orderBy('id').toArray()).find((r) => r.name === 'Spicy')!;
    expect(JSON.stringify(spicy)).toBe(JSON.stringify(before.find((r) => r.name === 'Spicy')));
    const notice = await db.notices.get(RULE_MIGRATION_NOTICE_V27_ID);
    expect(notice?.dropped.map((d) => d.name)).toEqual(['Spicy']);
    expect(notice?.dropped[0].reason).toMatch(/spicy/);
    expect(notice?.converted).toBe(7);
    // The rest still converted.
    expect(await db.rules.count()).toBe(before.length);
  });

  it('reports nothing when every rule converts', async () => {
    await openV26(OLD);

    await db.open();

    expect(await db.notices.get(RULE_MIGRATION_NOTICE_V27_ID)).toBeUndefined();
  });

  it('changes nothing on a second open', async () => {
    await openV26(OLD);
    await db.open();
    const once = JSON.stringify(await db.rules.orderBy('id').toArray());
    db.close();

    await db.open();

    expect(JSON.stringify(await db.rules.orderBy('id').toArray())).toBe(once);
  });

  it('leaves the rules alone when the library has no converted tag groups', async () => {
    const before = await openV26(OLD, { groups: [] });

    await db.open();

    expect(JSON.stringify(await db.rules.orderBy('id').toArray())).toBe(JSON.stringify(before));
    expect((await db.notices.get(RULE_MIGRATION_NOTICE_V27_ID))?.dropped).toHaveLength(7);
  });

  it('upgrades a v25 database through v26 to v27', async () => {
    await openV26(OLD, { version: 25 });

    await db.open();

    const rules = await db.rules.orderBy('id').toArray();
    expect(matchersOf(rules[0])[0][1]).toEqual(all(is('tags', '21:1'), not(oneOf('tags', ['23:1', '23:3']))));
  });
});

// v27 changed no stores, so v27 has v26's.
const V27_STORES = V26_STORES;

describe('v28 dishes keep only their part, category and tags', () => {
  afterAll(() => db.close());
  const now = '2026-01-01T00:00:00.000Z';
  const PARTS = [
    { id: 1, name: 'Base', position: 0, varied: true, legacy: 'base', created_at: now },
    { id: 2, name: 'Curry', position: 1, varied: true, legacy: 'curry', created_at: now },
    { id: 3, name: 'Subzi', position: 2, varied: true, legacy: 'subzi', created_at: now },
    { id: 4, name: 'Extras', position: 3, varied: false, legacy: 'extra', created_at: now },
    { id: 5, name: 'Dessert', position: 4, varied: true, created_at: now },
  ];
  const GROUPS = CONVERTED_TAG_GROUP_KEYS.map((k, i) => {
    const { name, position, multiple, values } = CONVERTED_TAG_GROUPS[k];
    return { id: i + 1, name, position, multiple, values: values.map((v, j) => ({ id: j + 1, name: v })), legacy: k, created_at: now };
  });
  const CATEGORIES = [
    { id: 1, kind: 'base', name: 'rice-based', part_id: 1, created_at: now },
    { id: 2, kind: 'extra', name: 'liquid', part_id: 4, created_at: now },
    { id: 3, kind: 'curry', name: 'lentil', part_id: 2, created_at: now },
    { id: 4, name: 'Halwa', part_id: 5, created_at: now },
  ];
  const old = (componentType: string, more: object) =>
    ({ componentType, dietary_tags: ['veg'], regional_tags: ['south-indian'], occasion_tags: [], created_at: now, ...more });
  const COMPONENTS = [
    // Converted: old fields beside the new ones, which agree.
    { id: 10, name: 'Rice', ...old('base', { base_category_id: 1, base_type: 'rice-based', part_id: 1, category_id: 1, tags: { 1: [1], 2: [], 3: [1], 4: [] }, frequency: 'frequent', notes: 'daily' }) },
    { id: 11, name: 'Rasam', ...old('extra', { extra_category_id: 2, extra_category: 'liquid', protein_tag: 'none', part_id: 4, category_id: 2, tags: { 1: [1], 2: [7], 3: [1], 4: [] } }) },
    // Moved to Subzi and retagged after conversion: its old fields disagree, and the new ones are kept as they are.
    { id: 12, name: 'Dal fry', ...old('curry', { curry_category: 'lentil', protein_tag: 'dal', part_id: 3, category_id: null, tags: { 1: [2] } }) },
    // Saved with no part (and no category or tags): converted from its old fields first, as v25 did.
    { id: 13, name: 'Dal tadka', ...old('curry', { curry_category: 'lentil', protein_tag: 'dal', regional_tags: ['north-indian'] }) },
    // Made in a part of the user's own: it never had the old fields.
    { id: 14, name: 'Sooji halwa', part_id: 5, category_id: 4, tags: { 1: [1] }, created_at: now },
    // A part and tags but no category_id: the category its old fields name is filled in.
    { id: 16, name: 'Curd rice', ...old('base', { base_category_id: 1, part_id: 1, tags: { 1: [1] } }) },
    // A part but no tags: the tags come from its old lists, and the category from its old field.
    { id: 17, name: 'Tomato rasam', ...old('extra', { extra_category_id: 2, part_id: 4 }) },
  ];
  const EXPECTED = [
    { id: 10, name: 'Rice', part_id: 1, category_id: 1, tags: { 1: [1], 2: [], 3: [1], 4: [] }, frequency: 'frequent', notes: 'daily', created_at: now },
    { id: 11, name: 'Rasam', part_id: 4, category_id: 2, tags: { 1: [1], 2: [7], 3: [1], 4: [] }, created_at: now },
    { id: 12, name: 'Dal fry', part_id: 3, category_id: null, tags: { 1: [2] }, created_at: now },
    { id: 13, name: 'Dal tadka', part_id: 2, category_id: 3, tags: { 1: [1], 2: [6], 3: [2], 4: [] }, created_at: now },
    { id: 14, name: 'Sooji halwa', part_id: 5, category_id: 4, tags: { 1: [1] }, created_at: now },
    { id: 16, name: 'Curd rice', part_id: 1, category_id: 1, tags: { 1: [1] }, created_at: now },
    { id: 17, name: 'Tomato rasam', part_id: 4, category_id: 2, tags: { 1: [1], 2: [], 3: [1], 4: [] }, created_at: now },
  ];

  async function openAt(version: 24 | 25 | 27, components: object[] = COMPONENTS) {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v = new Dexie('FoodPlannerDB');
    v.version(version).stores(version === 27 ? V27_STORES : V25_STORES);
    await v.open();
    await v.table('parts').bulkAdd(PARTS);
    await v.table('tag_groups').bulkAdd(GROUPS);
    await v.table('categories').bulkAdd(CATEGORIES);
    await v.table('components').bulkAdd(components);
    v.close();
    await db.open();
  }

  it('strips the old fields from every dish, keeping part, category and tags as stored', async () => {
    await openAt(27);

    expect(await dishesBeforeV31()).toEqual(EXPECTED);
  });

  // The converter's lookup over the fixture, as v28 builds it from the stored parts, categories and tag groups.
  const LOOKUP: ConvertLookup = {
    parts: { base: 1, curry: 2, subzi: 3, extra: 4 },
    curryCategory: new Map([['lentil', 3]]),
    knownCategories: new Set(CATEGORIES.map((c) => c.id)),
    tagGroups: Object.fromEntries(CONVERTED_TAG_GROUP_KEYS.map((k, i) => [k, { id: i + 1, valueId: convertedValueIds(k) }])) as ConvertLookup['tagGroups'],
  };

  it('gives the same rows as its pure transform, which finds nothing to change in its own output', async () => {
    const once = withoutOldFields(COMPONENTS as OldDish[], LOOKUP);
    expect(withoutOldFields(once as unknown as OldDish[], LOOKUP)).toEqual([]);
    await openAt(27);
    const written = new Map(once.map((r) => [r.id, r]));
    for (const row of await dishesBeforeV31()) if (written.has(row.id)) expect(row).toEqual(written.get(row.id));
  });

  it('fills no category from the old fields of a dish moved out of its type\'s part', () => {
    const moved = { id: 1, name: 'Dal fry', ...old('curry', { curry_category: 'lentil', part_id: 3, tags: {} }) } as OldDish;
    expect(withoutOldFields([moved], LOOKUP)).toEqual([{ id: 1, name: 'Dal fry', part_id: 3, tags: {}, created_at: now }]);
  });

  it('upgrades a v24 and a v25 database to the same dishes', async () => {
    await openAt(24);
    expect(await dishesBeforeV31()).toEqual(EXPECTED);

    await openAt(25);
    expect(await dishesBeforeV31()).toEqual(EXPECTED);
  });

  it('leaves a dish it cannot give a part exactly as it was', async () => {
    const lost = { id: 15, name: 'Mystery', ...old('dessert', {}) };
    await openAt(27, [...COMPONENTS, lost]);

    expect(await db.components.get(15)).toEqual(lost);
  });

  it('drops the indexes on the old fields', async () => {
    await openAt(27);

    expect(db.components.schema.indexes.map((i) => i.name).sort()).toEqual(['category_id', 'part_id']);
  });
});

const STAGE2_TEXT: Record<string, string> = {
  'extras-limit-breakfast': 'Extras: at most 2 per meal at breakfast',
  'extras-limit-lunch': 'Extras: at most 3 per meal at lunch',
  'extras-limit-dinner': 'Extras: at most 2 per meal at dinner',
  variety: 'Don\'t repeat bases, curries or subzis in the week (preferred)',
  spacing: 'Don\'t repeat bases, curries or subzis within 2 days (preferred)',
  'sides-only-when-asked': 'Avoid curries, subzis or extras (moderately)',
  'prefer-frequent': 'Prefer dishes marked frequent (slightly)',
  'avoid-rare': 'Avoid dishes marked rare (slightly)',
};

function parseSpecOrThrow(spec: unknown) {
  const parsed = parseSpec(spec);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.spec;
}

describe('a v25 database upgrades to today in one open', () => {
  afterAll(() => db.close());
  const now = '2026-01-01T00:00:00.000Z';
  const PARTS = [
    { id: 1, name: 'Base', position: 0, varied: true, legacy: 'base', created_at: now },
    { id: 2, name: 'Curry', position: 1, varied: true, legacy: 'curry', created_at: now },
    { id: 3, name: 'Subzi', position: 2, varied: true, legacy: 'subzi', created_at: now },
    { id: 4, name: 'Extras', position: 3, varied: false, legacy: 'extra', created_at: now },
  ];
  const GROUPS = CONVERTED_TAG_GROUP_KEYS.map((k, i) => {
    const { name, position, multiple, values } = CONVERTED_TAG_GROUPS[k];
    return { id: i + 1, name, position, multiple, values: values.map((v, j) => ({ id: j + 1, name: v })), legacy: k, created_at: now };
  });
  const CATEGORIES = [
    { id: 1, kind: 'base', name: 'rice-based', part_id: 1, created_at: now },
    { id: 2, kind: 'extra', name: 'liquid', part_id: 4, created_at: now },
    { id: 3, kind: 'curry', name: 'lentil', part_id: 2, created_at: now },
  ];
  const old = (componentType: string, more: object) =>
    ({ componentType, dietary_tags: ['veg'], regional_tags: ['south-indian'], occasion_tags: [], created_at: now, ...more });
  const FULL = { 1: [1], 2: [], 3: [1], 4: [] };
  const COMPONENTS = [
    { id: 10, name: 'Rice', ...old('base', { base_category_id: 1, part_id: 1, category_id: 1, tags: FULL }) },
    // A part but no category: the category its old field names is filled in, and so are its tags.
    { id: 11, name: 'Dal tadka', ...old('curry', { curry_category: 'lentil', protein_tag: 'dal', part_id: 2 }) },
    { id: 12, name: 'Beans poriyal', ...old('subzi', { part_id: 3, tags: FULL }) },
    { id: 13, name: 'Rasam', ...old('extra', { extra_category_id: 2, part_id: 4, category_id: 2, tags: FULL }) },
    // No part, and no part for its type: left exactly as it was.
    { id: 15, name: 'Mystery', ...old('dessert', {}) },
  ];
  const MEALS = [{ id: 1, name: 'Sunday lunch', base_id: 10, curry_id: 11, subzi_id: 12, created_at: now }, { id: 2, base_id: 10, created_at: now }];
  const EXTRAS = [{ meal_id: 1, component_id: 13 }, { meal_id: 1, component_id: 999 }, { meal_id: 2, component_id: 13 }];
  const RULES = [
    { name: 'Veg curries', enabled: true, created_at: now, spec: { template: 'only_allow', params: { strength: 'must', match: is('dietary_tags', 'veg'), parts: [2] } } },
    { name: 'No repeat', enabled: true, created_at: now, spec: { template: 'no_repeat', params: { match: { all: [] }, within: 'week', strength: 'prefer', cost: 2 } } },
  ];
  const PLAN = { slots: [{ day: 'monday', meal_slot: 'lunch', parts: { 1: [10], 2: [11], 3: [12], 4: [13] } }] };
  const LOCKS = { 'monday-lunch': [10, 11] };

  it('drops the meals, rewrites the rules to tags, strips and fills the dishes, and leaves the plan alone', async () => {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v25 = new Dexie('FoodPlannerDB');
    v25.version(25).stores(V25_STORES);
    await v25.open();
    await v25.table('parts').bulkAdd(PARTS);
    await v25.table('tag_groups').bulkAdd(GROUPS);
    await v25.table('categories').bulkAdd(CATEGORIES);
    await v25.table('components').bulkAdd(COMPONENTS);
    await v25.table('meals').bulkAdd(MEALS);
    await v25.table('meal_extras').bulkAdd(EXTRAS);
    await v25.table('rules').bulkAdd(RULES);
    await v25.table('active_plan').put({ id: 'current', updated_at: now, plan: PLAN, locks: LOCKS });
    const noRepeat = JSON.stringify((await v25.table('rules').toArray())[1]);
    v25.close();

    await db.open();

    // v26 folds the meals by part (its own tests read the fold at v26); v29 then drops the table.
    expect(db.backendDB().objectStoreNames.contains('meals')).toBe(false);
    expect(db.backendDB().objectStoreNames.contains('meal_extras')).toBe(false);

    const rules = await db.rules.orderBy('id').toArray();
    expect((rules[0].spec as { params: { match: Matcher } }).params.match).toEqual({ field: 'tags', op: 'has', value: '1:1' });
    expect(JSON.stringify(rules[1])).toBe(noRepeat);
    expect(await db.notices.get(RULE_MIGRATION_NOTICE_V27_ID)).toBeUndefined();

    const withoutOld = (c: object) => Object.fromEntries(Object.entries(c).filter(([k]) => !(OLD_DISH_KEYS as readonly string[]).includes(k)));
    expect(await dishesBeforeV31()).toEqual([
      withoutOld(COMPONENTS[0]),
      { ...withoutOld(COMPONENTS[1]), category_id: 3, tags: { 1: [1], 2: [6], 3: [1], 4: [] } },
      withoutOld(COMPONENTS[2]),
      withoutOld(COMPONENTS[3]),
      COMPONENTS[4],
    ]);

    expect(await movedActivePlan()).toMatchObject({ created_at: now, slots: PLAN, locks: LOCKS });
  });
});

describe('a tag value outside the starting list is added to its group, not skipped or dropped', () => {
  afterAll(() => db.close());
  const now = '2026-01-01T00:00:00.000Z';
  const PARTS = [
    { id: 1, name: 'Base', position: 0, varied: true, legacy: 'base', created_at: now },
    { id: 2, name: 'Curry', position: 1, varied: true, legacy: 'curry', created_at: now },
    { id: 3, name: 'Subzi', position: 2, varied: true, legacy: 'subzi', created_at: now },
    { id: 4, name: 'Extras', position: 3, varied: false, legacy: 'extra', created_at: now },
  ];
  // Group ids differ from value ids so a mix-up shows; the rows carry no next_value_id, as v21 wrote them.
  const GROUP_ID = { dietary: 21, protein: 22, regional: 23, occasion: 24 } as const;
  const GROUPS = CONVERTED_TAG_GROUP_KEYS.map((k) => ({
    id: GROUP_ID[k], name: CONVERTED_TAG_GROUPS[k].name, position: CONVERTED_TAG_GROUPS[k].position, multiple: CONVERTED_TAG_GROUPS[k].multiple,
    legacy: k, values: CONVERTED_TAG_GROUPS[k].values.map((name, i) => ({ id: i + 1, name })), created_at: now,
  }));
  const idOf = (k: keyof typeof GROUP_ID, name: string) => (CONVERTED_TAG_GROUPS[k].values as readonly string[]).indexOf(name) + 1;
  // The next id of each group is one past its old list: keto is dietary 6, tofu is protein 8.
  const KETO = CONVERTED_TAG_GROUPS.dietary.values.length + 1;
  const TOFU = CONVERTED_TAG_GROUPS.protein.values.length + 1;
  const old = (dietary: string[], protein: string | undefined) => ({
    componentType: 'curry', part_id: 2, created_at: now, dietary_tags: dietary, ...(protein && { protein_tag: protein }), regional_tags: [], occasion_tags: [],
  });
  // v21 dropped each off-list name when it made the tags; the old lists still hold them.
  const tagsOf = (dietary: string[], protein: string | undefined) => ({
    [GROUP_ID.dietary]: dietary.flatMap((n) => (idOf('dietary', n) ? [idOf('dietary', n)] : [])),
    [GROUP_ID.protein]: protein && idOf('protein', protein) ? [idOf('protein', protein)] : [],
    [GROUP_ID.regional]: [], [GROUP_ID.occasion]: [],
  });
  const dish = (id: number, dietary: string[], protein?: string, tags = tagsOf(dietary, protein)) =>
    ({ id, name: `Dish ${id}`, ...old(dietary, protein), tags });
  const COMPONENTS = [
    dish(30, ['veg', 'keto'], 'dal'),
    dish(31, ['keto']),
    dish(32, ['veg'], 'paneer'),
    // An off-list protein: given to a dish with no protein, never added beside one the dish has (one value per dish).
    dish(33, ['veg'], 'tofu'),
    dish(34, ['veg'], 'tofu', { ...tagsOf(['veg'], undefined), [GROUP_ID.protein]: [idOf('protein', 'paneer')] }),
  ];
  const stored = (name: string, spec: object) => ({ name, enabled: true, created_at: now, spec });
  const leafRule = (name: string, field: string, op: string, value: unknown) =>
    stored(name, { template: 'only_allow', params: { strength: 'must', match: { field, op, value }, parts: [2] } });
  const KETO_RULE = leafRule('Keto', 'dietary_tags', 'has', 'keto');
  const MAPPED = [
    KETO_RULE,
    leafRule('Fish single', 'protein_tag', 'in', 'fish'),
    leafRule('South single', 'regional_tags', 'hasAny', 'south-indian'),
    leafRule('Jain listed', 'dietary_tags', 'has', ['jain']),
  ];
  const CORRUPT = [
    leafRule('Number', 'dietary_tags', 'has', 5),
    leafRule('Wrong operator', 'dietary_tags', 'eq', 'veg'),
    // A corrupt rule naming an off-list value adds no value.
    leafRule('Two on eq', 'protein_tag', 'eq', ['egg', 'paleo']),
  ];

  async function openAt(version: 25 | 26 | 27, rules: object[], groups: object[] = GROUPS, components: object[] = COMPONENTS) {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v = new Dexie('FoodPlannerDB');
    v.version(version).stores(version === 25 ? V25_STORES : V26_STORES);
    await v.open();
    await v.table('parts').bulkAdd(PARTS);
    await v.table('tag_groups').bulkAdd(groups);
    await v.table('components').bulkAdd(components);
    await v.table('rules').bulkAdd(rules);
    const before = await v.table('rules').toArray() as RuleRecord[];
    v.close();
    await db.open();
    return before;
  }
  const matchOf = (r: RuleRecord) => (r.spec as { params: { match: Matcher } }).params.match;
  const dietary = async () => (await db.tag_groups.get(GROUP_ID.dietary))!;

  it('rewrites "dietary has keto" to the keto value it adds, and the same dishes match', async () => {
    await openAt(26, [KETO_RULE]);

    const [rule] = await db.rules.toArray();
    expect(matchOf(rule)).toEqual({ field: 'tags', op: 'has', value: `21:${KETO}` });
    const group = await dietary();
    expect(group.values.at(-1)).toEqual({ id: KETO, name: 'keto' });
    expect(group.values.filter((v) => v.name === 'keto')).toHaveLength(1);
    expect(group.next_value_id).toBe(KETO + 1);
    expect(await db.notices.get(RULE_MIGRATION_NOTICE_V27_ID)).toBeUndefined();
    // Before: the dishes whose old list has keto. After: the dishes whose tags have it.
    const before = COMPONENTS.filter((c) => c.dietary_tags.includes('keto')).map((c) => c.id);
    const fn = compileMatcher(matchOf(rule));
    const after = (await db.components.orderBy('id').toArray()).filter((c) => fn({ c: c as unknown as ComponentLike, part: 2, day: 'monday', meal: 'lunch' })).map((c) => c.id);
    expect(after).toEqual(before);
    expect(after).toEqual([30, 31]);
  });

  it('gives a dish that already has tags the off-list values of its old lists, keeping its own, and strips the old fields', async () => {
    await openAt(26, []);

    const dishes = await db.components.orderBy('id').toArray();
    const byId = new Map(dishes.map((c) => [c.id, c]));
    expect(byId.get(30)!.tags).toEqual({ ...tagsOf(['veg'], 'dal'), [GROUP_ID.dietary]: [1, KETO] });
    expect(byId.get(31)!.tags[GROUP_ID.dietary]).toEqual([KETO]);
    expect(byId.get(32)!.tags).toEqual(tagsOf(['veg'], 'paneer'));
    expect(byId.get(33)!.tags[GROUP_ID.protein]).toEqual([TOFU]);
    expect(byId.get(34)!.tags[GROUP_ID.protein]).toEqual([idOf('protein', 'paneer')]);
    for (const c of dishes) for (const k of OLD_DISH_KEYS) expect(k in c, `${c.id} ${k}`).toBe(false);
    expect((await db.tag_groups.get(GROUP_ID.protein))!.values.at(-1)).toEqual({ id: TOFU, name: 'tofu' });
  });

  it('reads a single value given to a list operator as a list of one, and a list of one given to has as the value', async () => {
    await openAt(26, MAPPED);

    const rules = await db.rules.orderBy('id').toArray();
    expect(rules.map(matchOf)).toEqual([
      { field: 'tags', op: 'has', value: `21:${KETO}` },
      { field: 'tags', op: 'hasAny', value: [`22:${idOf('protein', 'fish')}`] },
      { field: 'tags', op: 'hasAny', value: [`23:${idOf('regional', 'south-indian')}`] },
      { field: 'tags', op: 'has', value: `21:${idOf('dietary', 'jain')}` },
    ]);
    expect(await db.notices.get(RULE_MIGRATION_NOTICE_V27_ID)).toBeUndefined();
  });

  it('leaves only a corrupt rule as it was, and reports it, adding no value for it', async () => {
    const before = await openAt(26, [...MAPPED, ...CORRUPT]);

    const after = await db.rules.orderBy('id').toArray();
    for (const name of CORRUPT.map((r) => r.name)) {
      expect(JSON.stringify(after.find((r) => r.name === name)), name).toBe(JSON.stringify(before.find((r) => r.name === name)));
    }
    const notice = await db.notices.get(RULE_MIGRATION_NOTICE_V27_ID);
    expect(notice?.dropped.map((d) => d.name)).toEqual(['Number', 'Wrong operator', 'Two on eq']);
    expect(notice?.converted).toBe(MAPPED.length);
    expect((await db.tag_groups.get(GROUP_ID.protein))!.values.map((v) => v.name)).not.toContain('paleo');
  });

  it('leaves a rule whose tag group the library lost as it was, and does not make the group again', async () => {
    const before = await openAt(26, [KETO_RULE], GROUPS.filter((g) => g.legacy !== 'dietary'));

    expect(JSON.stringify((await db.rules.toArray())[0])).toBe(JSON.stringify(before[0]));
    expect((await db.notices.get(RULE_MIGRATION_NOTICE_V27_ID))?.dropped.map((d) => d.name)).toEqual(['Keto']);
    expect((await db.tag_groups.toArray()).some((g) => g.legacy === 'dietary')).toBe(false);
  });

  it('adds one value for a name a rule and a dish both use, and its transforms change nothing on a second pass', async () => {
    await openAt(26, [KETO_RULE]);
    expect((await dietary()).values.filter((v) => v.name === 'keto')).toHaveLength(1);

    // The pure steps, over the fixture.
    const names = [...offListRuleNames(KETO_RULE.spec, GROUP_ID), ...COMPONENTS.flatMap((c) => offListDishNames(c as OldDish))];
    const added = withTagValues(GROUPS as TagGroupRecord[], names);
    expect(added.map((g) => [g.id, g.values.slice(-1), g.next_value_id])).toEqual([
      [21, [{ id: KETO, name: 'keto' }], KETO + 1], [22, [{ id: TOFU, name: 'tofu' }], TOFU + 1],
    ]);
    const all = GROUPS.map((g) => added.find((a) => a.id === g.id) ?? g) as TagGroupRecord[];
    expect(withTagValues(all, names)).toEqual([]);
    const values = Object.fromEntries(all.map((g) => [g.legacy!, tagValueIds(g.legacy!, g.values)]));
    const once = convertTagFields(KETO_RULE.spec, GROUP_ID, values);
    expect(once).toEqual({ spec: { template: 'only_allow', params: { strength: 'must', match: { field: 'tags', op: 'has', value: `21:${KETO}` }, parts: [2] } } });
    expect(convertTagFields((once as { spec: unknown }).spec, GROUP_ID, values)).toEqual({ unchanged: true });
    const groups = Object.fromEntries(all.map((g) => [g.legacy!, { id: g.id, valueId: values[g.legacy!], multiple: g.multiple }]));
    const rows = withoutOldFields(COMPONENTS as OldDish[], undefined, groups);
    expect(rows.find((r) => r.id === 30)?.tags).toEqual({ ...tagsOf(['veg'], 'dal'), [GROUP_ID.dietary]: [1, KETO] });
    expect(withoutOldFields(rows as unknown as OldDish[], undefined, groups)).toEqual([]);
  });

  it('upgrades a v25 database in one open, the rule and the dish naming the same added value', async () => {
    await openAt(25, [KETO_RULE]);

    const [rule] = await db.rules.toArray();
    expect(matchOf(rule)).toEqual({ field: 'tags', op: 'has', value: `21:${KETO}` });
    expect((await dietary()).values.filter((v) => v.name === 'keto')).toEqual([{ id: KETO, name: 'keto' }]);
    expect((await db.components.get(31))!.tags[GROUP_ID.dietary]).toEqual([KETO]);
    expect((await db.components.get(30))!.tags[GROUP_ID.dietary]).toEqual([1, KETO]);
  });

  it('gives a dish v25 converts with no part its off-list values too: v25 drops them, and v28 adds them back from the old lists', async () => {
    const partless: Record<string, unknown> = dish(35, ['veg', 'keto'], 'tofu');
    delete partless.part_id;
    delete partless.tags;
    await openAt(25, [], GROUPS, [...COMPONENTS, partless]);

    const c = (await db.components.get(35))!;
    expect(c.part_id).toBe(2);
    expect(c.tags).toEqual({ ...tagsOf(['veg'], undefined), [GROUP_ID.dietary]: [1, KETO], [GROUP_ID.protein]: [TOFU] });
    for (const k of OLD_DISH_KEYS) expect(k in c, k).toBe(false);
  });

  it('upgrades a v27 database: the dishes still gain their off-list values before the old fields go', async () => {
    await openAt(27, []);

    expect((await db.components.get(31))!.tags[GROUP_ID.dietary]).toEqual([KETO]);
    expect((await dietary()).values.filter((v) => v.name === 'keto')).toEqual([{ id: KETO, name: 'keto' }]);
  });

  it('reads a name ignoring case and surrounding spaces, as a value name is checked, and adds no empty value', async () => {
    const dishes = [
      dish(40, ['veg', ' keto'], undefined, tagsOf(['veg'], undefined)),
      dish(41, ['Veg', ''], undefined, { ...tagsOf([], undefined) }),
    ];
    await openAt(26, [leafRule('Keto', 'dietary_tags', 'has', 'Keto'), leafRule('Empty', 'dietary_tags', 'has', ' ')], GROUPS, dishes);

    const group = await dietary();
    // One value, spelled as first seen (the rule), and none named '' or 'Veg'.
    expect(group.values.slice(CONVERTED_TAG_GROUPS.dietary.values.length)).toEqual([{ id: KETO, name: 'Keto' }]);
    const rules = await db.rules.orderBy('id').toArray();
    expect(matchOf(rules[0])).toEqual({ field: 'tags', op: 'has', value: `21:${KETO}` });
    expect((await db.notices.get(RULE_MIGRATION_NOTICE_V27_ID))?.dropped.map((d) => d.name)).toEqual(['Empty']);
    expect((await db.components.get(40))!.tags[GROUP_ID.dietary]).toEqual([1, KETO]);
    // 'Veg' is the starting veg, which a dish that has tags is never given back; '' is no name.
    expect((await db.components.get(41))!.tags[GROUP_ID.dietary]).toEqual([]);
  });

  it('gives an old dish a renamed starting value by its position, adding no value under the old name', async () => {
    const groups = GROUPS.map((g) => (g.legacy === 'dietary' ? { ...g, values: g.values.map((v) => (v.id === 1 ? { ...v, name: 'vegetarian' } : v)) } : g));
    const notTagged: Record<string, unknown> = dish(42, ['veg']);
    delete notTagged.tags;
    await openAt(26, [], groups, [notTagged]);

    expect((await db.components.get(42))!.tags[GROUP_ID.dietary]).toEqual([1]);
    expect((await dietary()).values).toEqual(groups.find((g) => g.legacy === 'dietary')!.values);
  });

  it('reuses a stored value of the same name, and never an id the group has had', async () => {
    const groups = GROUPS.map((g) => (g.legacy === 'dietary' ? { ...g, values: [...g.values, { id: 9, name: 'keto' }], next_value_id: 12 } : g));
    await openAt(26, [KETO_RULE], groups);

    expect(matchOf((await db.rules.toArray())[0])).toEqual({ field: 'tags', op: 'has', value: '21:9' });
    expect((await db.components.get(31))!.tags[GROUP_ID.dietary]).toEqual([9]);
    expect((await dietary()).next_value_id).toBe(12);
  });
});

// v28 stores: dishes keep only their part, category and tags.
const V28_STORES = { ...V27_STORES, components: '++id, part_id, category_id' };

describe('v29 saved meals are dropped', () => {
  afterAll(() => db.close());
  const now = '2026-01-01T00:00:00.000Z';
  const PARTS = [
    { id: 1, name: 'Base', position: 0, varied: true, legacy: 'base', created_at: now },
    { id: 2, name: 'Curry', position: 1, varied: true, legacy: 'curry', created_at: now },
    { id: 3, name: 'Subzi', position: 2, varied: true, legacy: 'subzi', created_at: now },
    { id: 4, name: 'Extras', position: 3, varied: false, legacy: 'extra', created_at: now },
    { id: 5, name: 'Dessert', position: 4, varied: true, created_at: now },
  ];
  const CATEGORIES = [
    { id: 1, kind: 'base', name: 'rice-based', part_id: 1, created_at: now },
    { id: 2, kind: 'extra', name: 'liquid', part_id: 4, created_at: now },
    { id: 3, kind: 'curry', name: 'lentil', part_id: 2, created_at: now },
    { id: 4, name: 'Halwa', part_id: 5, created_at: now },
  ];
  const COMPONENTS = [
    { id: 10, name: 'Rice', part_id: 1, category_id: 1, tags: { 1: [1] }, created_at: now },
    { id: 11, name: 'Dal tadka', part_id: 2, category_id: 3, tags: { 1: [1] }, created_at: now },
    { id: 13, name: 'Rasam', part_id: 4, category_id: 2, tags: {}, created_at: now },
  ];
  const MEALS = [
    { id: 1, name: 'Sunday lunch', parts: { 1: [10], 2: [11], 4: [13] }, created_at: now },
    { id: 2, parts: { 1: [10] }, created_at: now },
  ];
  const RULES = [
    { name: 'Lentil curries', enabled: true, created_at: now, spec: { template: 'only_allow', params: { strength: 'must', match: is('category', 3), parts: [2] } } },
  ];
  const PLAN = { slots: [{ day: 'monday', meal_slot: 'lunch', parts: { 1: [10], 2: [11], 4: [13] } }] };

  async function openV28(fill: (v28: Dexie) => Promise<void>) {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v28 = new Dexie('FoodPlannerDB');
    v28.version(28).stores(V28_STORES);
    await v28.open();
    await fill(v28);
    v28.close();
    await db.open();
  }
  const snapshot = async (d: Dexie) => JSON.stringify(await Promise.all(
    ['parts', 'components', 'rules', 'saved_plans', 'tag_groups'].map(async (t) => (await d.table(t).toArray()).filter((r) => r.week_start !== ACTIVE_WEEK).map(withoutIngredients)),
  ));
  const fillRealistic = async (v28: Dexie) => {
    await v28.table('parts').bulkAdd(PARTS);
    await v28.table('categories').bulkAdd(CATEGORIES);
    await v28.table('components').bulkAdd(COMPONENTS);
    await v28.table('meals').bulkAdd(MEALS);
    await v28.table('rules').bulkAdd(RULES);
    await v28.table('active_plan').put({ id: 'current', updated_at: now, plan: PLAN, locks: { 'monday-lunch': [10] } });
    await v28.table('saved_plans').add({ week_start: '2026-01-05', slots: PLAN, locks: {}, created_at: now });
  };

  it('drops the meals table and leaves dishes, rules, plans and parts as they were', async () => {
    let before = '';
    await openV28(async (v28) => {
      await fillRealistic(v28);
      before = await snapshot(v28);
    });

    expect(db.backendDB().objectStoreNames.contains('meals')).toBe(false);
    expect(db.tables.map((t) => t.name)).not.toContain('meals');
    expect(await snapshot(db)).toBe(before);
    expect(await movedActivePlan()).toMatchObject({ slots: PLAN, locks: { 'monday-lunch': [10] } });
  });
});

describe('v29 categories lose their stored kind', () => {
  afterAll(() => db.close());
  const now = '2026-01-01T00:00:00.000Z';
  const PARTS = [
    { id: 1, name: 'Base', position: 0, varied: true, legacy: 'base', created_at: now },
    { id: 2, name: 'Curry', position: 1, varied: true, legacy: 'curry', created_at: now },
    { id: 4, name: 'Extras', position: 3, varied: false, legacy: 'extra', created_at: now },
    { id: 5, name: 'Dessert', position: 4, varied: true, created_at: now },
  ];
  const CATEGORIES = [
    { id: 1, kind: 'base', name: 'rice-based', part_id: 1, created_at: now },
    { id: 2, kind: 'extra', name: 'liquid', part_id: 4, created_at: '2026-02-02T00:00:00.000Z' },
    { id: 3, kind: 'curry', name: 'lentil', part_id: 2, created_at: now },
    // A category of the user's own part never had a kind.
    { id: 4, name: 'Halwa', part_id: 5, created_at: now },
    // No part: its kind is all that says where it belongs, so it is kept, and the row left as it was.
    { id: 5, kind: 'base', name: 'Orphan', created_at: now },
  ];
  const EXPECTED = [
    { id: 1, name: 'rice-based', part_id: 1, created_at: now },
    { id: 2, name: 'liquid', part_id: 4, created_at: '2026-02-02T00:00:00.000Z' },
    { id: 3, name: 'lentil', part_id: 2, created_at: now },
    CATEGORIES[3],
    CATEGORIES[4],
  ];

  async function openV28() {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v28 = new Dexie('FoodPlannerDB');
    v28.version(28).stores(V28_STORES);
    await v28.open();
    await v28.table('parts').bulkAdd(PARTS);
    await v28.table('categories').bulkAdd(CATEGORIES);
    v28.close();
    await db.open();
  }

  it('strips kind from every category that has a part, leaving name, part and created_at, and a category without a part as it was', async () => {
    await openV28();

    expect(await db.categories.orderBy('id').toArray()).toEqual(EXPECTED);
  });

  it('drops the kind index', async () => {
    await openV28();

    expect(db.categories.schema.indexes.map((i) => i.name).sort()).toEqual(['name', 'part_id']);
  });

  it('gives the same rows as its pure row step, which finds nothing to change in its own output', async () => {
    await openV28();

    expect(withoutCategoryKind(CATEGORIES as OldCategory[])).toEqual(EXPECTED.slice(0, 3));
    expect(withoutCategoryKind(await db.categories.toArray())).toEqual([]);
  });
});

// v29 stores: saved meals dropped, categories keyed by part.
const V29_STORES = {
  categories: '++id, name, part_id',
  components: '++id, part_id, category_id',
  meals: null,
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
  parts: '++id',
  tag_groups: '++id',
};

describe('v30 a used library is marked as started', () => {
  afterAll(() => db.close());
  const now = '2026-01-01T00:00:00.000Z';
  const PART = { id: 1, name: 'Base', position: 0, varied: true, legacy: 'base', created_at: now };
  const DISH = { id: 10, name: 'Rice', part_id: 1, category_id: 1, tags: {}, created_at: now };
  const RULE = { id: 1, name: 'Rule', enabled: true, spec: { template: 'allowed_meals', params: { match: { field: 'id', op: 'is', value: 10 }, meals: ['lunch'], strength: 'must' } }, created_at: now };

  async function openV29(fill: (v29: Dexie) => Promise<void>) {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v29 = new Dexie('FoodPlannerDB');
    v29.version(29).stores(V29_STORES);
    await v29.open();
    await fill(v29);
    v29.close();
    await db.open();
  }

  it('marks a library with a part and no dishes as started', async () => {
    await openV29(async (v29) => { await v29.table('parts').add(PART); });

    expect(await db.app_state.toArray()).toEqual([{ id: 'app', initialised: true }]);
  });

  it('marks a library with a dish and no parts as started, and gives it no parts', async () => {
    await openV29(async (v29) => { await v29.table('components').add(DISH); });

    expect(await db.app_state.toArray()).toEqual([{ id: 'app', initialised: true }]);
    expect(await db.parts.count()).toBe(0);
  });

  it('leaves a library with neither unset, so it is still new', async () => {
    await openV29(async () => {});

    expect(await db.app_state.get('app')).toBeUndefined();
  });

  it('marks a library that has only tag groups as started', async () => {
    await openV29(async (v29) => { await v29.table('tag_groups').add({ name: 'Dietary', position: 0, multiple: true, values: [], legacy: 'dietary', created_at: now }); });

    expect(await db.app_state.toArray()).toEqual([{ id: 'app', initialised: true }]);
    expect(await db.parts.count()).toBe(0);
  });

  it('marks a library that has only rules, categories or saved plans as started', async () => {
    for (const [table, row] of [
      ['rules', RULE],
      ['categories', { id: 1, name: 'rice-based', part_id: 1, created_at: now }],
      ['saved_plans', { week_start: '2026-01-05', slots: [], locks: {}, created_at: now }],
    ] as const) {
      await openV29(async (v29) => { await v29.table(table).add(row); });

      expect(await db.app_state.toArray(), table).toEqual([{ id: 'app', initialised: true }]);
    }
  });

  it('writes to no other table', async () => {
    const rows = async (d: Dexie) => JSON.stringify(await Promise.all(['parts', 'components', 'rules', 'categories', 'saved_plans', 'notices'].map((t) => d.table(t).toArray())));
    let before = '';
    await openV29(async (v29) => {
      await v29.table('parts').add(PART);
      await v29.table('components').add(DISH);
      await v29.table('rules').add(RULE);
      before = await rows(v29);
    });

    expect(await rows(db)).toBe(before);
  });
});

describe('v31 starter dishes get their ingredients', () => {
  afterAll(() => db.close());
  const now = '2026-01-01T00:00:00.000Z';
  const dish = (id: number, name: string, more: object = {}) => ({ id, name, part_id: 2, category_id: 1, tags: { 1: [2] }, frequency: 'rare', notes: 'mild', created_at: now, ...more });
  const RULE = { id: 1, name: 'Rule', enabled: true, spec: { template: 'exclude', params: { match: { field: 'id', op: 'eq', value: 1 } } }, created_at: now };
  const PLAN = { id: 'current', plan: { slots: [{ day: 'monday', meal_slot: 'lunch', parts: { 2: [1] } }] }, locks: {}, updated_at: now };

  async function openV30(dishes: object[]) {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v30 = new Dexie('FoodPlannerDB');
    v30.version(30).stores({ ...V29_STORES, app_state: 'id' });
    await v30.open();
    await v30.table('app_state').add({ id: 'app', initialised: true });
    await v30.table('components').bulkAdd(dishes);
    await v30.table('rules').add(RULE);
    await v30.table('active_plan').add(PLAN);
    v30.close();
    await db.open();
  }

  it('fills a dish that still has a starter name and no ingredients, and leaves the rest of it as it was', async () => {
    await openV30([dish(1, 'Dal Tadka'), dish(2, 'dal  makhani')]);

    expect(await db.components.toArray()).toEqual([
      dish(1, 'Dal Tadka', { ingredients: STARTER_DISH_INGREDIENTS['Dal Tadka'] }),
      dish(2, 'dal  makhani', { ingredients: STARTER_DISH_INGREDIENTS['Dal Makhani'] }),
    ]);
  });

  it('leaves a renamed dish, a dish of the user and a dish that has ingredients as they were', async () => {
    const dishes = [dish(1, 'Dal Tadka (ours)'), dish(2, 'Khichdi'), dish(3, 'Rajma', { ingredients: ['Red beans'] })];
    await openV30(dishes);

    expect(await db.components.toArray()).toEqual(dishes);
  });

  it('stores the shop group of each starting ingredient, no list, and changes no other table', async () => {
    await openV30([dish(1, 'Dal Tadka')]);

    expect(await db.ingredients.count()).toBe(STARTER_INGREDIENTS.length);
    expect(await db.ingredients.get('toordal')).toEqual({ key: 'toordal', name: 'Toor dal', group: 'grains' });
    expect(await db.shopping_lists.count()).toBe(0);
    expect(await db.rules.toArray()).toEqual([RULE]);
    expect(await movedActivePlan()).toMatchObject({ slots: PLAN.plan, locks: {} });
    expect(await db.app_state.toArray()).toEqual([{ id: 'app', initialised: true }]);
  });

  it('leaves an unused database new, for the seed to fill', async () => {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    await db.open();
    expect(await db.ingredients.count()).toBe(0);

    await seedIndianLibrary();

    expect(await db.ingredients.count()).toBe(STARTER_INGREDIENTS.length);
    expect((await db.components.toArray()).filter((c) => !c.ingredients?.length)).toEqual([]);
  });
});

describe('v32 drops the copy of the current plan', () => {
  afterAll(() => db.close());
  const now = '2026-01-07T12:00:00.000Z';
  const week = (dish: number) => ({ slots: [{ day: 'monday', meal_slot: 'lunch', parts: { 1: [dish] } }] });
  const ACTIVE = { id: 'current', plan: week(1), locks: { 'monday-lunch': [1] }, updated_at: now };

  async function openV31(fill: (d: Dexie) => Promise<unknown>) {
    db.close();
    await Dexie.delete('FoodPlannerDB');
    const v31 = new Dexie('FoodPlannerDB');
    v31.version(31).stores({ ...V29_STORES, app_state: 'id', ingredients: 'key', shopping_lists: 'week_start' });
    await v31.open();
    await fill(v31);
    v31.close();
    await db.open();
  }

  it('leaves the saved weeks as they were when the current one is among them', async () => {
    const saved = [
      { id: 1, week_start: '2025-12-29', slots: week(3), locks: {}, created_at: now },
      { id: 2, week_start: '2026-01-05', slots: week(2), locks: {}, created_at: now },
    ];
    await openV31(async (d) => { await d.table('saved_plans').bulkAdd(saved); await d.table('active_plan').add(ACTIVE); });
    expect(await db.saved_plans.toArray()).toEqual(saved);
    expect(db.backendDB().objectStoreNames.contains('active_plan')).toBe(false);
  });

  it('moves a plan no saved week holds to the week it was saved in', async () => {
    await openV31((d) => d.table('active_plan').add(ACTIVE));
    expect(await db.saved_plans.toArray()).toEqual([{ id: 1, week_start: '2026-01-05', slots: week(1), locks: { 'monday-lunch': [1] }, created_at: now }]);
  });

  it('opens with no current plan, an empty one, or one with no readable date', async () => {
    for (const row of [undefined, { ...ACTIVE, plan: { slots: [] } }, { ...ACTIVE, updated_at: 'yesterday' }]) {
      await openV31(async (d) => { if (row) await d.table('active_plan').add(row); });
      expect(await db.saved_plans.count()).toBe(0);
    }
  });
});
