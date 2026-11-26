import { describe, expect, it } from 'vitest';
import { roleLocksOf, upgradeLocks, upgradeSlot } from './plan-upgrade';
import type { LegacyPlanSlot } from '@/types/plan';

const LEGACY = { base: 1, curry: 2, subzi: 3, extra: 4 };
const slot = (more: Partial<LegacyPlanSlot> = {}): LegacyPlanSlot =>
  ({ day: 'monday', meal_slot: 'lunch', base_id: 1, extra_ids: [], ...more });

describe('upgradeSlot', () => {
  it('holds every converted part, empty ones as []', () => {
    expect(upgradeSlot(slot({ curry_id: 7, extra_ids: [20, 21] }), LEGACY)).toEqual({
      day: 'monday', meal_slot: 'lunch', parts: { 1: [1], 2: [7], 3: [], 4: [20, 21] },
    });
  });
});

describe('upgradeLocks', () => {
  it('locks the dishes of each locked role, by meal', () => {
    const locks = { 'monday-lunch-base': true, 'monday-lunch-curry': true, 'monday-lunch-extras': true };
    expect(upgradeLocks(locks, [slot({ curry_id: 7, extra_ids: [20, 21] })])).toEqual({ 'monday-lunch': [1, 7, 20, 21] });
  });

  it('drops a locked curry on a meal with no curry', () => {
    expect(upgradeLocks({ 'monday-lunch-curry': true }, [slot()])).toEqual({});
  });

  it('ignores false entries', () => {
    expect(upgradeLocks({ 'monday-lunch-base': false, 'monday-lunch-curry': true }, [slot({ curry_id: 7 })])).toEqual({ 'monday-lunch': [7] });
  });

  it('drops a key whose meal has no slot', () => {
    expect(upgradeLocks({ 'tuesday-dinner-base': true }, [slot()])).toEqual({});
  });
});

describe('roleLocksOf', () => {
  it('locks a role when it holds a dish and every dish it holds is locked', () => {
    const s = slot({ curry_id: 7, extra_ids: [20, 21] });
    expect(roleLocksOf({ 'monday-lunch': [1, 7, 20] }, [s])).toEqual({ 'monday-lunch-base': true, 'monday-lunch-curry': true });
  });

  it('gives back the role locks upgradeLocks took, except a lock on an empty role', () => {
    const s = slot({ curry_id: 7, extra_ids: [20] });
    const roles = { 'monday-lunch-curry': true, 'monday-lunch-extras': true, 'monday-lunch-subzi': true };
    expect(roleLocksOf(upgradeLocks(roles, [s]), [s])).toEqual({ 'monday-lunch-curry': true, 'monday-lunch-extras': true });
  });
});
