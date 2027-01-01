import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { startLibrary } from '@/db/new-library';
import { db } from '@/db/client';
import { openDatabase } from '@/db/open';
import { setupLibrary } from '@/setup/library';
import { answersFor, askedSteps, CUISINE, type Answers } from '@/setup/questions';
import { seedIndianLibrary } from '@/test/indian-library';
import type { WeeklyPlan } from '@/types/plan';
import { deleteComponent } from './food-db';
import { readLibrary } from './library-rows';
import { deletePart } from './parts-edit';
import { saveWeekPlan } from './plan-db';
import { generatePlan } from './planning';
import { getSetupState, saveSetup, skipSetup, trySetup } from './setup-db';
import { takeSnapshot } from './snapshot';

const NOW = '2026-01-01T00:00:00.000Z';
const tables = async () => (await takeSnapshot()).tables;
const dishNames = async () => (await db.components.toArray()).map((d) => d.name);
const ruleNames = async () => (await db.rules.toArray()).map((r) => r.name);
const finish = async (cuisines: string[], edited: Answers = { diet: ['veg'] }, skipped: ReadonlySet<string> = new Set()) => {
  const { stored, setup_answers } = await getSetupState();
  const lib = setupLibrary(stored, cuisines);
  return saveSetup(lib, answersFor(lib, { ...edited, [CUISINE]: cuisines }, setup_answers, skipped), skipped, cuisines);
};
/** A library made before cuisines were chosen: its state names none. */
const makeOld = async (state: object = {}) => {
  await seedIndianLibrary();
  await db.app_state.put({ id: 'app', initialised: true, ...state });
};

beforeEach(async () => {
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
});

describe('opening the app', () => {
  it('marks a new library as waiting for setup and puts nothing in it', async () => {
    await Promise.all([startLibrary(), startLibrary()]);
    expect(await db.app_state.toArray()).toEqual([{ id: 'app', initialised: true, setup: 'pending', cuisines: [] }]);
    const { app_state: _state, ...rest } = await tables();
    expect(Object.values(rest).flat()).toEqual([]);
  });

  it('changes nothing in a library that is there, whatever was deleted from it', async () => {
    await makeOld();
    const before = await tables();
    db.close();
    await openDatabase();
    expect(await tables()).toEqual(before);

    for (const table of [db.components, db.parts, db.categories, db.tag_groups, db.rules]) await table.clear();
    db.close();
    await openDatabase();
    expect(await db.components.count() + await db.parts.count()).toBe(0);
    expect((await getSetupState()).setup).toBeUndefined();
  });

  it('only marks as started a library that holds dishes or parts and never was', async () => {
    await db.components.add({ name: 'Mine', part_id: 1 } as never);
    await startLibrary();
    expect(await db.app_state.get('app')).toEqual({ id: 'app', initialised: true });
    expect(await dishNames()).toEqual(['Mine']);
  });

  it('takes the database of the version before as it is', async () => {
    await makeOld({ setup: 'done', setup_answers: { diet: ['veg'] } });
    const before = await tables();
    const version = db.verno;
    // No upgrade came with the cuisines: the new field is only absent.
    db.close();
    const raw = await new Dexie('FoodPlannerDB').open();
    expect(raw.verno).toBe(version);
    raw.close();
    await openDatabase();
    expect(await tables()).toEqual(before);
    expect((await readLibrary()).cuisines).toEqual(['indian']);
  });
});

describe('turning setup down', () => {
  it('before choosing gives simple home cooking without meat, fish or egg, which plans a full week', async () => {
    await openDatabase();
    expect(await skipSetup()).toEqual({ vegetarian: true });
    expect(await db.app_state.get('app')).toEqual({ id: 'app', initialised: true, setup: 'skipped', cuisines: ['everyday'] });
    expect(await ruleNames()).toContain('No meat, fish or egg');
    const { plan, problems, ruleIssues } = await generatePlan({ seed: 1 });
    expect(plan.slots.filter((s) => Object.values(s.parts).flat().length > 0)).toHaveLength(21);
    expect([...problems.filter((p) => p.level === 'hard'), ...ruleIssues]).toEqual([]);
    const dietary = (await db.tag_groups.toArray()).find((g) => g.legacy === 'dietary')!;
    const dishes = await db.components.toArray();
    for (const id of plan.slots.flatMap((s) => Object.values(s.parts).flat())) expect(dishes.find((d) => d.id === id)!.tags[dietary.id]).toContain(1);
  });

  it('after choosing keeps the cuisines and the diet answered', async () => {
    await openDatabase();
    expect(await skipSetup(['italian', 'mexican'], { diet: ['egg'] })).toEqual({ vegetarian: false });
    expect((await getSetupState()).setup_answers).toEqual({ diet: ['egg'] });
    expect((await readLibrary()).cuisines).toEqual(['italian', 'mexican']);
    expect(await ruleNames()).toContain('No meat or fish');
    expect(await dishNames()).toEqual(expect.arrayContaining(['Minestrone', 'Fish Tacos']));
  });

  it('with an empty library chosen gives one without dishes', async () => {
    await openDatabase();
    expect(await skipSetup(['own'])).toEqual({ vegetarian: false });
    expect(await db.components.count()).toBe(0);
    expect(await db.parts.count()).toBe(2);
  });

  it('adds nothing to an Indian library made before cuisines were chosen, waiting or not', async () => {
    for (const state of [{ setup: 'pending' }, { setup: 'done' }, {}]) {
      await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
      await makeOld(state);
      const { app_state: _before, ...before } = await tables();
      await skipSetup(['italian'], { diet: ['all'] });
      const { app_state: after, ...rows } = await tables();
      expect(rows).toEqual(before);
      expect(after).toEqual([{ id: 'app', initialised: true, ...('setup' in state && { setup: state.setup === 'pending' ? 'skipped' : 'done' }) }]);
    }
  });
});

describe('finishing setup', () => {
  it('writes the library and the answers together, and not one of them twice', async () => {
    await openDatabase();
    await finish(['chinese']);
    expect((await getSetupState()).setup).toBe('done');
    const names = await dishNames();
    expect(names).toContain('Vegetable Chow Mein');
    expect(names).not.toContain('Idli');
    expect((await getSetupState()).setup_answers).not.toHaveProperty(CUISINE);
    const once = await tables();
    await finish([], {});
    expect(await tables()).toEqual(once);
  });

  it('tries a week with dishes that are not stored yet', async () => {
    await openDatabase();
    const before = await tables();
    expect((await trySetup([], new Set(), ['indian', 'italian'])).broken).toEqual([]);
    expect(await tables()).toEqual(before);
  });

  it('writes nothing when the library changed while the questions were open', async () => {
    await makeOld();
    const lib = setupLibrary(await readLibrary(), ['italian']);
    await db.components.add({ name: 'Added in another tab', part_id: 1, tags: {}, created_at: NOW } as never);
    const before = await tables();
    await expect(saveSetup(lib, { diet: ['veg'] }, new Set(), ['italian'])).rejects.toThrow('changed');
    expect(await tables()).toEqual(before);
  });
});

describe('adding a cuisine to a library in use', () => {
  it('keeps everything made, edited and deleted since, and gives no new row an id a saved week names', async () => {
    await makeOld({ setup: 'done', setup_answers: { diet: ['all'] } });
    const [idli, last] = [(await db.components.toArray()).find((d) => d.name === 'Idli')!, (await db.components.orderBy('id').last())!];
    const plan: WeeklyPlan = { slots: [{ day: 'monday', meal_slot: 'lunch', parts: { 1: [idli.id], 4: [last.id] } }] };
    await saveWeekPlan('2026-01-05', plan, {});
    await deleteComponent(idli.id);
    await deleteComponent(last.id);
    const extras = (await db.parts.toArray()).find((p) => p.legacy === 'extra')!;
    await db.components.where('part_id').equals(extras.id).delete();
    await deletePart(extras.id);
    await db.components.update(2, { notes: 'mine', name: 'Lemon rice of ours' });
    const before = await tables();

    await finish(['italian'], { diet: ['all'] });

    const after = await tables();
    for (const name of ['components', 'categories', 'parts', 'saved_plans', 'ingredients'] as const) expect(after[name], name).toEqual(expect.arrayContaining(before[name]));
    const added = after.components.slice(before.components.length);
    expect(added.map((d) => d.name)).toContain('Minestrone');
    expect(added.every((d) => Number(d.id) > last.id)).toBe(true);
    expect(after.components.map((d) => d.name)).not.toContain('Idli');
    expect(after.parts.map((p) => p.name)).toEqual(['Base', 'Curry', 'Subzi', 'Side']);
    // Rules nobody made in setup are all there; only defaults that follow the parts say more.
    const mine = (rows: typeof before.rules) => rows.filter((r) => !r.setup_key && !r.default_key);
    expect(after.rules).toEqual(expect.arrayContaining(mine(before.rules)));
    expect((await readLibrary()).cuisines).toEqual(['indian', 'italian']);
  });

  it('starts the new cuisine at its meals beside what was answered before, and is not offered it again', async () => {
    await openDatabase();
    await finish(['indian']);
    const { stored, setup_answers } = await getSetupState();
    const lib = setupLibrary(stored, ['italian']);
    const answers = answersFor(lib, {}, setup_answers);
    const label = (ids: readonly string[]) => ids.map((id) => [...lib.categories, ...lib.parts].find((r) => String(r.id) === id)!.name);
    expect(label(answers['main-lunch'])).toEqual(['rice-based', 'Soups and salads', 'Wraps and sandwiches', 'Pasta and grains']);
    expect(answers['with-dinner']).toHaveLength(2);

    await finish(['italian'], {});
    const again = await getSetupState();
    const [step] = askedSteps(setupLibrary(again.stored), {});
    expect(step.step.title(setupLibrary(again.stored))).toBe('Do you cook anything else?');
    expect(step.questions[0].choices.map((c) => c.id)).toEqual(['chinese', 'mexican', 'middle-eastern', 'everyday']);
    expect((await generatePlan({ seed: 1 })).problems.filter((p) => p.level === 'hard')).toEqual([]);
  });
});
