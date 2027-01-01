import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setApiKey } from '@/assistant/key-store';
import { db } from '@/db/client';
import { seedIndianLibrary } from '@/test/indian-library';
import { VersionedDexie } from '@/db/versioned-dexie';
import { parseSpec } from '@/rules';
import { addOwnLine, getShoppingList, setIngredientGroup, setTicked } from './shopping-db';
import { ALL_DAYS, type WeeklyPlan } from '@/types/plan';
import { getWeekPlan, saveWeekPlan } from './plan-db';
import { checkSnapshot, MAX_SNAPSHOT_BYTES, parseSnapshot, restoreSnapshot, summariseSnapshot, takeSnapshot, type Snapshot } from './snapshot';
import { getISOWeekStart } from './week-utils';

const now = '2026-01-01T00:00:00.000Z';
const contents = async () => (await takeSnapshot()).tables;
const throughJson = (s: Snapshot): Snapshot => JSON.parse(JSON.stringify(s));

/** The starting library with one planned week, a skipped meal, a leftover, a lock and ingredients. */
async function fillLibrary() {
  await seedIndianLibrary();
  const [first, second] = await db.components.toArray();
  const none = Object.fromEntries((await db.parts.toArray()).map((p) => [p.id, []]));
  await db.components.update(first.id, { ingredients: ['wheat flour', 'oil'], notes: 'பூரி — fried' });
  const plan: WeeklyPlan = {
    slots: ALL_DAYS.flatMap((day) => (['breakfast', 'lunch', 'dinner'] as const).map((meal_slot) => {
      if (day === 'sunday' && meal_slot === 'dinner') return { day, meal_slot, parts: {}, skipped: true as const };
      // As a skip rule leaves a meal, and one planned by hand against that rule.
      if (day === 'monday' && meal_slot === 'breakfast') return { day, meal_slot, parts: none, skipped: true as const, skippedBy: 7 };
      const slot = { day, meal_slot, parts: { [first.part_id]: [first.id], [second.part_id + 1]: [second.id] } };
      if (day === 'tuesday' && meal_slot === 'breakfast') return { ...slot, unskipped: true as const };
      return day === 'tuesday' && meal_slot === 'lunch' ? { ...slot, leftovers: { [first.id]: 'monday-dinner' as const } } : slot;
    })),
  };
  await saveWeekPlan('2026-01-05', plan, { 'monday-lunch': [first.id] });
  await saveWeekPlan(getISOWeekStart(new Date()), plan, {});
}

async function emptyDatabase() {
  db.close();
  await db.delete();
  await db.open();
}

describe('snapshot', () => {
  beforeEach(async () => {
    await emptyDatabase();
    await fillLibrary();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('holds every table of the database, with its versions and the time', async () => {
    const snapshot = await takeSnapshot();
    expect(snapshot).toMatchObject({ format: 'food-planner-snapshot', formatVersion: 1, databaseVersion: db.latestVersion });
    expect(Math.abs(Date.now() - Date.parse(snapshot.createdAt))).toBeLessThan(60_000);
    expect(Object.keys(snapshot.tables).sort()).toEqual(db.tables.map((t) => t.name).sort());
    expect(snapshot.tables.components).toHaveLength(await db.components.count());
  });

  it('restores everything on another browser, as it was', async () => {
    const snapshot = throughJson(await takeSnapshot());
    await emptyDatabase();

    await restoreSnapshot(snapshot);

    expect(await contents()).toEqual(snapshot.tables);
    const slots = (await getWeekPlan('2026-01-05'))?.slots.slots;
    expect(slots).toHaveLength(21);
    expect(slots?.filter((s) => s.skipped || s.unskipped || s.leftovers).map((s) => [s.day, s.meal_slot, s.skipped, s.skippedBy, s.unskipped, Object.values(s.leftovers ?? {})])).toEqual([
      ['monday', 'breakfast', true, 7, undefined, []],
      ['tuesday', 'breakfast', undefined, undefined, true, []],
      ['tuesday', 'lunch', undefined, undefined, undefined, ['monday-dinner']],
      ['sunday', 'dinner', true, undefined, undefined, []],
    ]);
    expect((await getWeekPlan('2026-01-05'))?.locks['monday-lunch']).toHaveLength(1);
    // The library counts as started, so the next open does not seed it again.
    await seedIndianLibrary();
    expect(await contents()).toEqual(snapshot.tables);
    // A new dish gets an id no restored dish has.
    const dish = snapshot.tables.components[0];
    const added = await db.components.add({ name: 'New', part_id: Number(dish.part_id), tags: {}, created_at: now });
    expect(snapshot.tables.components.map((c) => c.id)).not.toContain(added);
  });

  it('keeps ingredients, their shop groups, and what was ticked and added to the shopping list', async () => {
    await setIngredientGroup('Ghee', 'dairy');
    await setTicked('2026-01-05', 'onion', true);
    await addOwnLine('2026-01-05', 'Dish soap');
    const snapshot = throughJson(await takeSnapshot());
    await emptyDatabase();

    await restoreSnapshot(snapshot);

    expect(await getShoppingList('2026-01-05')).toEqual({ week_start: '2026-01-05', ticked: ['onion'], own: ['Dish soap'] });
    expect((await db.ingredients.get('ghee'))?.group).toBe('dairy');
    expect((await db.components.toArray())[0].ingredients).toEqual(['wheat flour', 'oil']);
    expect(await contents()).toEqual(snapshot.tables);
  });

  it('replaces what is there: rows added since the snapshot are gone, deleted ones are back', async () => {
    const snapshot = await takeSnapshot();
    await db.components.clear();
    await db.rules.add({ name: 'Later', enabled: true, spec: { template: 'no_repeat', params: { parts: [], strength: 'must' } } as never, created_at: now });

    await restoreSnapshot(snapshot);

    expect(await contents()).toEqual(snapshot.tables);
  });

  it('says what it holds: dishes, the rules the Rules page lists, and weeks', async () => {
    const summary = summariseSnapshot(await takeSnapshot());
    expect(summary).toEqual({
      dishes: await db.components.count(),
      rules: (await db.rules.toArray()).filter((r) => r.owner_component_id === undefined).length,
      weeks: 2,
    });
  });

  it('never holds the Gemini key or anything else in localStorage', async () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v), removeItem: (k: string) => stored.delete(k) });
    setApiKey('AIza-very-secret');
    expect([...stored.values()]).toEqual(['AIza-very-secret']);

    const text = JSON.stringify(await takeSnapshot());

    for (const [key, value] of stored) {
      expect(text).not.toContain(value);
      expect(text).not.toContain(key);
    }
  });

  describe('from an older version', () => {
    const envelope = (databaseVersion: number, tables: Snapshot['tables']): Snapshot =>
      ({ format: 'food-planner-snapshot', formatVersion: 1, databaseVersion, createdAt: now, tables });

    it('is brought up to date by the database upgrades (v28: saved meals dropped, category kind stripped, library started)', async () => {
      const slots = [{ day: 'monday', meal_slot: 'lunch', parts: { 1: [10] } }];
      await restoreSnapshot(envelope(28, {
        parts: [{ id: 1, name: 'Base', position: 0, varied: true, legacy: 'base', created_at: now }],
        categories: [{ id: 1, kind: 'base', name: 'rice-based', part_id: 1, created_at: now }],
        components: [{ id: 10, name: 'Rice', part_id: 1, category_id: 1, tags: {}, created_at: now }],
        meals: [{ id: 1, name: 'Sunday lunch', parts: { 1: [10] }, created_at: now }],
        rules: [], tag_groups: [], notices: [], preferences: [],
        active_plan: [{ id: 'current', plan: { slots }, locks: {}, updated_at: now }],
        saved_plans: [{ id: 3, week_start: '2026-01-05', slots: { slots }, locks: {}, created_at: now }],
      }));

      expect(await db.categories.toArray()).toEqual([{ id: 1, name: 'rice-based', part_id: 1, created_at: now }]);
      expect(await db.app_state.toArray()).toEqual([{ id: 'app', initialised: true }]);
      expect((await db.components.toArray()).map((c) => c.name)).toEqual(['Rice']);
      expect((await getWeekPlan('2026-01-05'))?.slots).toEqual({ slots });
      // The running week's plan had no saved week of its own (v32 moves it to one and drops its table).
      expect((await getWeekPlan('2025-12-29'))?.slots).toEqual({ slots });
    });

    it('gives starter dishes their ingredients (v30: before the shopping list)', async () => {
      const dish = { part_id: 1, tags: {}, created_at: now };
      await restoreSnapshot(envelope(30, {
        parts: [{ id: 1, name: 'Base', position: 0, varied: true, legacy: 'base', created_at: now }],
        components: [{ ...dish, id: 1, name: 'Idli' }, { ...dish, id: 2, name: 'Khichdi' }],
        categories: [], rules: [], tag_groups: [], notices: [], preferences: [], active_plan: [], saved_plans: [],
        app_state: [{ id: 'app', initialised: true }],
      }));

      expect((await db.components.toArray()).map((c) => c.ingredients)).toEqual([['Idli rice', 'Urad dal', 'Methi seeds'], undefined]);
      expect((await db.ingredients.get('uraddal'))?.group).toBe('grains');
      expect(await db.shopping_lists.count()).toBe(0);
    });

    it('goes through every upgrade since (v13: rules, dishes and plans of the old shape)', async () => {
      await restoreSnapshot(envelope(13, {
        categories: [{ id: 1, kind: 'base', name: 'rice-based', created_at: now }],
        components: [
          { id: 1, name: 'Rice', componentType: 'base', base_type: 'rice-based', base_category_id: 1, dietary_tags: ['veg'], regional_tags: [], occasion_tags: [], created_at: now },
          { id: 2, name: 'Sambar', componentType: 'curry', curry_category: 'lentil', dietary_tags: ['veg'], regional_tags: [], occasion_tags: [], created_at: now },
        ],
        rules: [{ id: 1, name: 'Rice at lunch', enabled: true, created_at: now, compiled_filter: { type: 'rule', target: { mode: 'base_category', category_id: 1 }, scope: { days: null, slots: null }, effects: [{ kind: 'allowed_slots', slots: ['lunch'] }] } }],
        meals: [], meal_extras: [], preferences: [],
        active_plan: [],
        saved_plans: [{ id: 1, week_start: '2026-01-05', slots: { slots: [{ day: 'monday', meal_slot: 'lunch', base_id: 1, curry_id: 2, extra_ids: [] }] }, locks: { 'monday-lunch-curry': true }, created_at: now }],
      }));

      const partOf = Object.fromEntries((await db.components.toArray()).map((c) => [c.name, c.part_id]));
      const week = await getWeekPlan('2026-01-05');
      expect(week?.slots.slots[0].parts).toMatchObject({ [partOf.Rice]: [1], [partOf.Sambar]: [2] });
      expect(week?.locks).toEqual({ 'monday-lunch': [2] });
      const rule = (await db.rules.toArray()).find((r) => r.name === 'Rice at lunch');
      expect(parseSpec(rule?.spec).ok).toBe(true);
    });
  });

  describe('refused, with nothing changed', () => {
    const cases: [string, RegExp, (s: Snapshot) => unknown][] = [
      ['another kind of file', /not a Food Planner backup/, () => ({ name: 'package', version: '1.0.0' })],
      ['something that is not an object', /not a Food Planner backup/, () => [1, 2]],
      ['a newer format', /newer version/, (s) => ({ ...s, formatVersion: 2, tables: 'moved' })],
      ['a newer database', /newer version/, (s) => ({ ...s, databaseVersion: s.databaseVersion + 1 })],
      ['a missing time', /damaged/, (s) => ({ ...s, createdAt: undefined })],
      ['a missing table', /damaged/, (s) => ({ ...s, tables: { ...s.tables, rules: undefined } })],
      ['an unknown table', /damaged/, (s) => ({ ...s, tables: { ...s.tables, secrets: [] } })],
      ['a row that is not an object', /damaged/, (s) => ({ ...s, tables: { ...s.tables, rules: ['x'] } })],
      ['a duplicate key', /damaged/, (s) => ({ ...s, tables: { ...s.tables, rules: [...s.tables.rules, s.tables.rules[0]] } })],
      ['a row without its key', /damaged/, (s) => ({ ...s, tables: { ...s.tables, notices: [{ kind: 'rule-cleanup' }] } })],
      ['a dish without a name', /damaged/, (s) => ({ ...s, tables: { ...s.tables, components: [{ ...s.tables.components[0], name: undefined }] } })],
      ['an ingredient in a shop group that does not exist', /damaged/, (s) => ({ ...s, tables: { ...s.tables, ingredients: [{ key: 'salt', name: 'Salt', group: 'moon' }] } })],
      ['a shopping list without its ticks', /damaged/, (s) => ({ ...s, tables: { ...s.tables, shopping_lists: [{ week_start: '2026-01-05', own: [] }] } })],
      ['a plan without meals', /damaged/, (s) => ({ ...s, tables: { ...s.tables, saved_plans: [{ id: 1, week_start: '2026-01-05', slots: {}, locks: {}, created_at: now }] } })],
    ];

    it.each(cases)('%s', async (_name, message, change) => {
      const before = await contents();
      const changed: unknown = JSON.parse(JSON.stringify(change(throughJson(await takeSnapshot()))));

      await expect(restoreSnapshot(changed)).rejects.toThrow(message);

      expect(await contents()).toEqual(before);
      expect(await Dexie.exists('FoodPlannerDB-restore')).toBe(false);
    });

    it('a failure part way through replacing the data', async () => {
      const snapshot = await takeSnapshot();
      await db.components.toCollection().modify({ notes: 'changed since' });
      const before = await contents();
      const last = db.tables[db.tables.length - 1];
      vi.spyOn(last, 'bulkAdd').mockImplementation(() => { throw new Error('disk trouble'); });

      await expect(restoreSnapshot(snapshot)).rejects.toThrow('disk trouble');

      vi.restoreAllMocks();
      expect(await contents()).toEqual(before);
    });

    it('text that is not JSON, or is cut short, or is too large', async () => {
      const text = JSON.stringify(await takeSnapshot());
      expect(() => parseSnapshot('hello')).toThrow(/not a Food Planner backup/);
      expect(() => parseSnapshot(text.slice(0, -100))).toThrow(/damaged/);
      expect(() => parseSnapshot(' '.repeat(MAX_SNAPSHOT_BYTES + 1))).toThrow(/too large/);
      expect(parseSnapshot(text)).toEqual(JSON.parse(text));
    });
  });

  it('includes a table a later version adds, and restores an older snapshot into it', async () => {
    const older = await takeSnapshot();
    const later = new VersionedDexie('LaterDB');
    for (const { name, schema: { primKey, indexes } } of db.tables) {
      later.version(db.latestVersion).stores({ [name]: [primKey.src, ...indexes.map((i) => i.src)].join(', ') });
    }
    later.version(db.latestVersion + 1).stores({ pantry: '++id' });
    try {
      await later.table('pantry').add({ name: 'Rice, 5 kg' });
      const snapshot = await takeSnapshot(later);
      expect(snapshot.tables.pantry).toEqual([{ id: 1, name: 'Rice, 5 kg' }]);

      await later.table('pantry').clear();
      await restoreSnapshot(snapshot, later);
      expect(await later.table('pantry').toArray()).toEqual([{ id: 1, name: 'Rice, 5 kg' }]);

      expect((await checkSnapshot(older, later)).tables.pantry).toEqual([]);
    } finally {
      later.close();
      await Dexie.delete('LaterDB');
    }
  });
});
