import { describe, expect, it } from 'vitest';
import type { PlanSlot, WeeklyPlan } from '@/types/plan';
import { keptLocks, mealChoices, mealsAsPlanned, pinsAround, pinsForMeal, pinsFromLocks, settleMeal } from './pins';

// Parts in meal order: the converted Base 1, Curry 2, Subzi 3 and Extras 4.
const parts = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
const dishes = [
  { id: 1, part_id: 1 }, { id: 2, part_id: 2 }, { id: 3, part_id: 1 }, { id: 4, part_id: 3 }, { id: 5, part_id: 4 },
];

const plan: WeeklyPlan = {
  slots: [
    { day: 'monday', meal_slot: 'lunch', parts: { 1: [1], 2: [2], 3: [], 4: [5] } },
    { day: 'tuesday', meal_slot: 'dinner', parts: { 1: [3], 2: [], 3: [4], 4: [] } },
  ],
};

describe('pinsFromLocks', () => {
  it('pins only the locked dishes, by part, and skips meals with nothing locked', () => {
    expect(pinsFromLocks(plan, { 'monday-lunch': [2, 5], 'tuesday-dinner': [] }, dishes, parts))
      .toEqual({ pins: { 'monday-lunch': { 2: [2], 4: [5] } }, dropped: 0 });
  });

  it('pins a locked base and subzi', () => {
    expect(pinsFromLocks(plan, { 'tuesday-dinner': [3, 4] }, dishes, parts))
      .toEqual({ pins: { 'tuesday-dinner': { 1: [3], 3: [4] } }, dropped: 0 });
  });

  it('pins a locked Dessert dish in the Dessert part', () => {
    const withDessert = { slots: [{ day: 'monday', meal_slot: 'lunch', parts: { 1: [1], 2: [], 3: [], 4: [], 5: [7] } }] } as WeeklyPlan;
    expect(pinsFromLocks(withDessert, { 'monday-lunch': [7] }, [...dishes, { id: 7, part_id: 5 }], [...parts, { id: 5 }]))
      .toEqual({ pins: { 'monday-lunch': { 5: [7] } }, dropped: 0 });
  });

  it('pins a locked dish in the part it is in now, not where the plan holds it', () => {
    // Dish 5 was an extra when the plan was made, and has since moved to a new Side part.
    const moved = dishes.map((d) => (d.id === 5 ? { ...d, part_id: 6 } : d));
    expect(pinsFromLocks(plan, { 'monday-lunch': [5] }, moved, [...parts, { id: 6 }]))
      .toEqual({ pins: { 'monday-lunch': { 6: [5] } }, dropped: 0 });
  });

  it('keeps the first of two locked dishes that both now sit in the first part', () => {
    const moved = dishes.map((d) => (d.id === 5 ? { ...d, part_id: 1 } : d));
    expect(pinsFromLocks(plan, { 'monday-lunch': [1, 5] }, moved, parts))
      .toEqual({ pins: { 'monday-lunch': { 1: [1] } }, dropped: 1 });
  });

  it('counts a first-part dish locked twice as one lock, not a dropped one', () => {
    expect(pinsFromLocks(plan, { 'monday-lunch': [1, 1, 2] }, dishes, parts))
      .toEqual({ pins: { 'monday-lunch': { 1: [1], 2: [2] } }, dropped: 0 });
  });

  it('drops a lock on a dish that no longer exists', () => {
    expect(pinsFromLocks(plan, { 'monday-lunch': [99, 2] }, dishes, parts))
      .toEqual({ pins: { 'monday-lunch': { 2: [2] } }, dropped: 1 });
  });
});

describe('pinsForMeal', () => {
  it('pins other meals exactly, and only the first part and locked dishes of the meal', () => {
    expect(pinsForMeal(plan, { 'monday-lunch': [5], 'tuesday-dinner': [4] }, dishes, parts, 'monday-lunch'))
      .toEqual({
        'monday-lunch': { 1: [1], 4: [5] },
        'tuesday-dinner': { 1: [3], 2: [], 3: [4], 4: [] },
      });
  });

  it('pins every part of the other meals, a part the stored meal does not name held empty', () => {
    const withDessert = [...parts, { id: 5 }];
    expect(pinsForMeal(plan, {}, dishes, withDessert, 'monday-lunch')['tuesday-dinner'])
      .toEqual({ 1: [3], 2: [], 3: [4], 4: [], 5: [] });
  });

  it.each([
    [2, { 1: [1], 2: [9] }],
    [3, { 1: [1], 3: [9] }],
    [4, { 1: [1], 4: [9] }],
    [1, { 1: [9] }],
  ] as const)('pins a dish picked by hand in part %s with the first part and leaves the other parts free', (part, mine) => {
    const pins = pinsForMeal(plan, {}, dishes, parts, 'monday-lunch', { part, id: 9 });
    expect(pins['monday-lunch']).toEqual(mine);
    expect(pins['tuesday-dinner']).toEqual({ 1: [3], 2: [], 3: [4], 4: [] });
  });

  it('keeps the locked dishes beside a pick, and the pick wins over the dish it replaces', () => {
    expect(pinsForMeal(plan, { 'monday-lunch': [5, 2] }, dishes, parts, 'monday-lunch', { part: 2, id: 9, replacing: 2 })['monday-lunch'])
      .toEqual({ 1: [1], 2: [9], 4: [5] });
  });

  it('adds a pick without `replacing` to the locked dishes of its part', () => {
    expect(pinsForMeal(plan, { 'monday-lunch': [5] }, dishes, parts, 'monday-lunch', { part: 4, id: 9 })['monday-lunch'])
      .toEqual({ 1: [1], 4: [5, 9] });
  });
  it('leaves the first part free when the meal holds no dish in it (the parts were reordered)', () => {
    // Curry (2) is now first; Tuesday dinner holds no curry, so the re-plan must choose one.
    const reordered = [{ id: 2 }, { id: 1 }, { id: 3 }, { id: 4 }];
    const mine = pinsForMeal(plan, {}, dishes, reordered, 'tuesday-dinner', { part: 3, id: 9, replacing: 4 })['tuesday-dinner'];
    expect(mine).toEqual({ 3: [9] });
    expect(mine).not.toHaveProperty('2');
  });

  it('keeps a locked first-part dish when the meal holds none there', () => {
    const reordered = [{ id: 2 }, { id: 1 }, { id: 3 }, { id: 4 }];
    const moved = [...dishes, { id: 8, part_id: 2 }];
    expect(pinsForMeal(plan, { 'tuesday-dinner': [8] }, moved, reordered, 'tuesday-dinner')['tuesday-dinner']).toEqual({ 2: [8] });
  });
});

describe('settleMeal', () => {
  const picked: PlanSlot = { day: 'monday', meal_slot: 'lunch', parts: { 1: [1], 2: [20], 3: [], 4: [5] } };
  const pair = (component: number, by: number) => ({ day: 'monday', meal: 'lunch', component, by }) as const;
  const found = (over: Record<number, number[]>): PlanSlot => ({ ...picked, parts: { ...picked.parts, ...over } });
  // Curry and Subzi hold one dish a meal.
  const single = new Set([2, 3]);
  const curry = { part: 2, id: 20 };

  it('takes the found dish of the first part when the meal held none there (the parts were reordered)', () => {
    // Subzi (3) is now first and the meal held no subzi: the planner chose 30 freely.
    expect(settleMeal(picked, curry, found({ 3: [30] }), [], single, 3).parts[3]).toEqual([30]);
    // A meal that holds a first-part dish keeps it.
    expect(settleMeal(picked, curry, found({ 1: [3] }), [], single, 1).parts[1]).toEqual([1]);
  });

  it('adds a side the pick brings and keeps the rest', () => {
    expect(settleMeal(picked, curry, found({ 4: [5, 7] }), [pair(7, 20)], single).parts[4]).toEqual([5, 7]);
  });

  it('follows the chain: a side brought by a side the pick brought', () => {
    const settled = settleMeal(picked, curry, found({ 3: [30], 4: [8] }), [pair(30, 20), pair(8, 30)], single);
    expect(settled.parts).toEqual({ 1: [1], 2: [20], 3: [30], 4: [5, 8] });
  });

  it('a brought dish replaces the one dish of a part that holds one', () => {
    const subzi = { part: 3, id: 30 };
    const before: PlanSlot = { ...picked, parts: { ...picked.parts, 3: [30] } };
    const settled = settleMeal(before, subzi, { ...before, parts: { ...before.parts, 2: [21] } }, [pair(21, 30)], single);
    expect(settled.parts[2]).toEqual([21]);
  });

  it('keeps a brought dish in a part the meal did not hold', () => {
    expect(settleMeal(picked, curry, found({ 5: [40] }), [pair(40, 20)], single).parts[5]).toEqual([40]);
  });

  it('leaves out a side the base brings that the user had removed (a)', () => {
    expect(settleMeal(picked, curry, found({ 4: [5, 7] }), [pair(7, 1)], single)).toEqual(picked);
  });

  it('leaves out a side brought by a dish the pass chose freely, and keeps the old dish (b)', () => {
    expect(settleMeal(picked, curry, found({ 3: [31], 4: [5, 7] }), [pair(7, 31)], single)).toEqual(picked);
  });

  it('ignores the pairs of other meals', () => {
    expect(settleMeal(picked, curry, found({ 4: [5, 7] }), [{ ...pair(7, 20), day: 'tuesday' }], single)).toEqual(picked);
  });
});

describe('mealChoices and mealsAsPlanned', () => {
  const parts = { 1: [] };
  const week: WeeklyPlan = {
    slots: [
      { day: 'monday', meal_slot: 'breakfast', parts, skipped: true, skippedBy: 4 },
      { day: 'monday', meal_slot: 'lunch', parts, skipped: true },
      { day: 'monday', meal_slot: 'dinner', parts: { 1: [1] } },
      { day: 'tuesday', meal_slot: 'breakfast', parts: { 1: [1] }, unskipped: true },
    ],
  };

  it('planning again keeps what was decided by hand and leaves a skip by a rule to the rules', () => {
    expect(mealChoices(week)).toEqual({ 'monday-lunch': 'skip', 'tuesday-breakfast': 'plan' });
  });

  it('checking a plan takes every meal as it is', () => {
    expect(mealsAsPlanned(week)).toEqual({ 'monday-breakfast': 'skip', 'monday-lunch': 'skip', 'monday-dinner': 'plan', 'tuesday-breakfast': 'plan' });
  });
});

describe('leftovers', () => {
  // Dish 2 is cooked for Monday lunch and eaten again on Tuesday dinner.
  const again: WeeklyPlan = { slots: [plan.slots[0], { ...plan.slots[1], parts: { ...plan.slots[1].parts, 2: [2] }, leftovers: { 2: 'monday-lunch' } }] };

  it('are pinned with the dish they come from, beside the locks, and are not locks themselves', () => {
    expect(pinsFromLocks(again, { 'tuesday-dinner': [4] }, dishes, parts))
      .toEqual({ pins: { 'monday-lunch': { 2: [2] }, 'tuesday-dinner': { 2: [2], 3: [4] } }, dropped: 0 });
    expect(keptLocks(again, { 'tuesday-dinner': [4, 99] }, dishes, parts)).toEqual({ 'tuesday-dinner': [4] });
  });

  it('of a dish gone from the library are not pinned, and not counted as a dropped lock', () => {
    expect(pinsFromLocks(again, {}, dishes.filter((d) => d.id !== 2), parts)).toEqual({ pins: {}, dropped: 0 });
  });

  it('stay when another first dish is picked in either meal', () => {
    expect(pinsForMeal(again, {}, dishes, parts, 'monday-lunch', { part: 1, id: 9, replacing: 1 })['monday-lunch']).toEqual({ 1: [9], 2: [2] });
    expect(pinsForMeal(again, {}, dishes, parts, 'tuesday-dinner', { part: 1, id: 9, replacing: 3 })['tuesday-dinner']).toEqual({ 1: [9], 2: [2] });
  });

  it('pinsAround frees only the empty parts of the meal', () => {
    expect(pinsAround(plan, parts, 'tuesday-dinner')).toEqual({ 'monday-lunch': { 1: [1], 2: [2], 3: [], 4: [5] }, 'tuesday-dinner': { 1: [3], 3: [4] } });
  });
});
