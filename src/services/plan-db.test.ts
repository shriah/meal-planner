import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '@/db/client';
import { saveWeekPlan, getWeekPlan } from '@/services/plan-db';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import type { WeeklyPlan } from '@/types/plan';

// ─── Helper: make a minimal valid WeeklyPlan ──────────────────────────────────

function makePlan(baseId = 1): WeeklyPlan {
  const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
  const slots = ['breakfast', 'lunch', 'dinner'] as const;
  return {
    slots: days.flatMap(day =>
      slots.map(meal_slot => ({
        day,
        meal_slot,
        parts: { 1: [baseId], 2: [], 3: [], 4: [] },
      }))
    ),
  };
}

// ─── beforeEach: clear relevant tables ───────────────────────────────────────

beforeEach(async () => {
  await db.transaction('rw', db.parts, db.tag_groups, db.components, db.app_state, () => ensurePartsAndTagGroups()); // the app creates them at start
  await db.saved_plans.clear();
});

// ─── Week-keyed CRUD (new) ────────────────────────────────────────────────────

describe('saveWeekPlan / getWeekPlan', () => {
  it('saveWeekPlan stores and getWeekPlan retrieves by week_start key', async () => {
    const plan = makePlan();
    const locks = { 'monday-lunch': [1] };
    await saveWeekPlan('2026-03-16', plan, locks);

    const record = await getWeekPlan('2026-03-16');
    expect(record).toBeDefined();
    expect(record!.week_start).toBe('2026-03-16');
    expect(record!.slots).toEqual(plan);
    expect(record!.locks).toEqual(locks);
  });

  it('getWeekPlan returns undefined for non-existent week', async () => {
    const result = await getWeekPlan('2026-01-01');
    expect(result).toBeUndefined();
  });

  it('saveWeekPlan upserts — second save overwrites first', async () => {
    const plan1 = makePlan(1);
    const plan2 = makePlan(2);
    await saveWeekPlan('2026-03-16', plan1, {});
    await saveWeekPlan('2026-03-16', plan2, { 'tuesday-dinner': [2] });

    const record = await getWeekPlan('2026-03-16');
    expect(record).toBeDefined();
    // Should have the second plan's data
    expect(record!.slots.slots[0].parts[1]).toEqual([2]);
    expect(record!.locks['tuesday-dinner']).toEqual([2]);

    // Only one record should exist in the table
    const count = await db.saved_plans.count();
    expect(count).toBe(1);
  });

  it('two saves at once of a week not saved before leave one record', async () => {
    await Promise.all([saveWeekPlan('2026-03-16', makePlan(1), {}), saveWeekPlan('2026-03-16', makePlan(2), {})]);
    expect(await db.saved_plans.count()).toBe(1);
    expect((await getWeekPlan('2026-03-16'))!.slots.slots[0].parts[1]).toEqual([2]);
  });
});
