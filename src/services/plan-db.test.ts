import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '@/db/client';
import { saveActivePlan, getActivePlan } from '@/services/plan-db';
import { saveWeekPlan, getWeekPlan } from '@/services/plan-db';
import { getISOWeekStart } from '@/services/week-utils';
import { ensurePartsAndTagGroups } from '@/db/parts-store';
import { legacyPartIds } from '@/db/parts';
import type { LegacyWeeklyPlan as WeeklyPlan } from '@/types/plan';

// ─── Helper: make a minimal valid WeeklyPlan ──────────────────────────────────

function makePlan(baseId = 1): WeeklyPlan {
  const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
  const slots = ['breakfast', 'lunch', 'dinner'] as const;
  return {
    slots: days.flatMap(day =>
      slots.map(meal_slot => ({
        day,
        meal_slot,
        base_id: baseId,
        extra_ids: [],
      }))
    ),
  };
}

// ─── beforeEach: clear relevant tables ───────────────────────────────────────

beforeEach(async () => {
  await db.transaction('rw', db.parts, db.tag_groups, () => ensurePartsAndTagGroups()); // the app creates them at start
  await db.saved_plans.clear();
  await db.active_plan.clear();
});

// ─── Active plan functions (existing) ─────────────────────────────────────────

describe('getActivePlan / saveActivePlan', () => {
  it('returns undefined when no active plan exists', async () => {
    const result = await getActivePlan();
    expect(result).toBeUndefined();
  });

  it('saves and retrieves active plan', async () => {
    const plan = makePlan();
    await saveActivePlan({ plan, locks: { 'monday-breakfast-base': true } });
    const result = await getActivePlan();
    expect(result).toBeDefined();
    expect(result!.plan).toEqual(plan);
    expect(result!.locks['monday-breakfast-base']).toBe(true);
  });
});

describe('plans stored by part, locks by dish', () => {
  it('stores each meal by part and each role lock as the dishes it holds', async () => {
    const legacy = legacyPartIds(await db.parts.toArray());
    const plan = { slots: [{ day: 'monday' as const, meal_slot: 'lunch' as const, base_id: 1, curry_id: 7, extra_ids: [20, 21] }] };
    await saveActivePlan({ plan, locks: { 'monday-lunch-curry': true, 'monday-lunch-extras': true } });

    const stored = await db.active_plan.get('current');
    expect(stored!.plan.slots).toEqual([{ day: 'monday', meal_slot: 'lunch', parts: { [legacy.base]: [1], [legacy.curry]: [7], [legacy.subzi]: [], [legacy.extra]: [20, 21] } }]);
    expect(stored!.locks).toEqual({ 'monday-lunch': [7, 20, 21] });
    expect((await getActivePlan())!.locks).toEqual({ 'monday-lunch-curry': true, 'monday-lunch-extras': true });
  });

  it('a lock on a role with no dish holds nothing, so it does not come back', async () => {
    const plan = { slots: [{ day: 'monday' as const, meal_slot: 'lunch' as const, base_id: 1, extra_ids: [] }] };
    await saveActivePlan({ plan, locks: { 'monday-lunch-base': true, 'monday-lunch-curry': true, 'monday-lunch-extras': true } });

    expect((await getActivePlan())!.locks).toEqual({ 'monday-lunch-base': true });
  });
});

// ─── Week-keyed CRUD (new) ────────────────────────────────────────────────────

describe('saveWeekPlan / getWeekPlan', () => {
  it('saveWeekPlan stores and getWeekPlan retrieves by week_start key', async () => {
    const plan = makePlan();
    const locks = { 'monday-lunch-base': true };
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
    await saveWeekPlan('2026-03-16', plan2, { 'tuesday-dinner-base': true });

    const record = await getWeekPlan('2026-03-16');
    expect(record).toBeDefined();
    // Should have the second plan's data
    expect(record!.slots.slots[0].base_id).toBe(2);
    expect(record!.locks['tuesday-dinner-base']).toBe(true);

    // Only one record should exist in the table
    const count = await db.saved_plans.count();
    expect(count).toBe(1);
  });

  it('saveWeekPlan for current week writes through to active_plan', async () => {
    const currentWeekStart = getISOWeekStart(new Date());
    const plan = makePlan(42);
    const locks = { 'friday-breakfast-base': true };

    await saveWeekPlan(currentWeekStart, plan, locks);

    const active = await getActivePlan();
    expect(active).toBeDefined();
    expect(active!.plan).toEqual(plan);
    expect(active!.locks).toEqual(locks);
  });

  it('saveWeekPlan for a past week does NOT write through to active_plan', async () => {
    const pastWeekStart = '2025-01-06'; // definitely not this week
    const plan = makePlan(99);
    await saveWeekPlan(pastWeekStart, plan, {});

    const active = await db.active_plan.get('current');
    expect(active).toBeUndefined();
  });
});
