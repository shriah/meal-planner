import { describe, expect, it } from 'vitest';
import type { PlanSlot } from '@/types/plan';
import { mealDishIds, mealRows } from './meal-order';

const slot: PlanSlot = { day: 'monday', meal_slot: 'lunch', parts: { 1: [10], 2: [20], 5: [50, 51], 9: [90], 7: [70] } };

describe('meal order', () => {
  it('lists the parts by their place in the list, not by id, then the dishes of parts not listed', () => {
    // Dessert (5) was moved above Curry (2); parts 7 and 9 are no longer listed.
    const parts = [{ id: 1 }, { id: 5 }, { id: 2 }, { id: 4 }];
    expect(mealRows(slot, parts)).toEqual({
      rows: [{ part: 1, ids: [10] }, { part: 5, ids: [50, 51] }, { part: 2, ids: [20] }, { part: 4, ids: [] }],
      other: [70, 90],
    });
    expect(mealDishIds(slot, parts)).toEqual([10, 50, 51, 20, 70, 90]);
  });

  it('with no parts lists every dish by part id', () => {
    expect(mealDishIds(slot, [])).toEqual([10, 20, 50, 51, 70, 90]);
  });
});
