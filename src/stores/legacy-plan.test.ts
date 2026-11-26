import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { ensurePartsAndTagGroups } from '@/db/parts-store';
import { legacyPartIds } from '@/db/parts';
import { getLegacyActivePlan, legacyPinsFromLocks, saveLegacyActivePlan } from './legacy-plan';
import type { ComponentRecord } from '@/types/component';
import type { PartRecord } from '@/types/part';

// The store keeps legacy meals and role locks until it holds plans by part; storage is by part with dish locks.
beforeEach(async () => {
  await db.transaction('rw', db.parts, db.tag_groups, () => ensurePartsAndTagGroups()); // the app creates them at start
  await db.active_plan.clear();
});

describe('the legacy plan bridge', () => {
  it('stores each meal by part and each role lock as the dishes it holds', async () => {
    const legacy = legacyPartIds(await db.parts.toArray());
    const plan = { slots: [{ day: 'monday' as const, meal_slot: 'lunch' as const, base_id: 1, curry_id: 7, extra_ids: [20, 21] }] };
    await saveLegacyActivePlan({ plan, locks: { 'monday-lunch-curry': true, 'monday-lunch-extras': true } });

    const stored = await db.active_plan.get('current');
    expect(stored!.plan.slots).toEqual([{ day: 'monday', meal_slot: 'lunch', parts: { [legacy.base]: [1], [legacy.curry]: [7], [legacy.subzi]: [], [legacy.extra]: [20, 21] } }]);
    expect(stored!.locks).toEqual({ 'monday-lunch': [7, 20, 21] });
    const back = await getLegacyActivePlan();
    expect(back!.plan).toEqual(plan);
    expect(back!.locks).toEqual({ 'monday-lunch-curry': true, 'monday-lunch-extras': true });
  });

  it('a lock on a role with no dish holds nothing, so it does not come back', async () => {
    const plan = { slots: [{ day: 'monday' as const, meal_slot: 'lunch' as const, base_id: 1, extra_ids: [] }] };
    await saveLegacyActivePlan({ plan, locks: { 'monday-lunch-base': true, 'monday-lunch-curry': true, 'monday-lunch-extras': true } });

    expect((await getLegacyActivePlan())!.locks).toEqual({ 'monday-lunch-base': true });
  });

  it('pins the locked roles of a legacy week by part', () => {
    const parts = [1, 2, 3, 4].map((id, i) => ({ id, legacy: (['base', 'curry', 'subzi', 'extra'] as const)[i] })) as PartRecord[];
    const library = [{ id: 1, part_id: 1 }, { id: 7, part_id: 2 }] as ComponentRecord[];
    const plan = { slots: [{ day: 'monday' as const, meal_slot: 'lunch' as const, base_id: 1, curry_id: 7, extra_ids: [] }] };
    expect(legacyPinsFromLocks(plan, { 'monday-lunch-curry': true }, { library, parts })).toEqual({ 'monday-lunch': { 2: [7] } });
  });
});
