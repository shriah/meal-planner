// Leftovers: a dish fixed in a meal but cooked for an earlier one. A maximum over several meals counts what is made; a
// minimum, a maximum of none and a single meal count what is eaten.
import { describe, expect, it } from 'vitest';
import type { CountConstraint } from './constraints';
import { is } from './matcher';
import { buildModel, planWeek } from './plan';
import { score } from './scorer';
import { component, planOf, TEST_PARTS } from './test-utils';
import type { LeftoverDishes, Pins } from './types';

const SAMBAR = 11;
const library = [1, 2, 3, 4, 5].map((id) => component('base', { id })).concat([SAMBAR, 12].map((id) => component('curry', { id })));
const count = (groupBy: CountConstraint['groupBy'], bounds: CountConstraint['bounds'], more: Partial<CountConstraint> = {}): CountConstraint =>
  ({ kind: 'count', id: 'c', label: 'c', origin: 'rule', select: is('id', SAMBAR), groupBy, bounds, ...more });

/** Sambar on Monday lunch (slot 1) and dinner (slot 2). */
const week = planOf([{ base: 1 }, { base: 2, curry: SAMBAR }, { base: 3, curry: SAMBAR }]);
const EATEN_AGAIN: LeftoverDishes = { 'monday-dinner': [SAMBAR] };
/** What the constraint makes of the week: each problem's bound and count. */
const judged = (c: CountConstraint, leftovers?: LeftoverDishes, plan = week) =>
  score(buildModel({ library, parts: TEST_PARTS, constraints: [c], leftovers }), plan, true).justifications
    .filter((j) => j.constraintId === 'c').map((j) => [j.bound.kind, j.actual, j.units]);

describe('leftovers', () => {
  it.each([
    ['a day', 'day'], ['the week', 'plan'], ['some days', { days: 7 }], ['each dish over the week', 'component'], ['each dish over some days', ['component', { days: 7 }]],
  ] as const)('are not counted by a maximum over %s', (_, groupBy) => {
    const c = count(groupBy as CountConstraint['groupBy'], { hardMax: 1 });
    expect(judged(c)).toEqual([['hardMax', 2, 1]]);
    expect(judged(c, EATEN_AGAIN)).toEqual([]);
  });

  it('are counted by a maximum of none, whatever it covers', () => {
    expect(judged(count('day', { hardMax: 0 }), EATEN_AGAIN)).toEqual([['hardMax', 2, 2]]);
    expect(judged(count('slot', { hardMax: 0 }), EATEN_AGAIN)).toHaveLength(2);
    expect(judged(count('plan', { softMax: 0, hardMax: 1 }), EATEN_AGAIN)).toEqual([['softMax', 2, 2]]);
  });

  it('meet a minimum, also one with a maximum on the same count', () => {
    expect(judged(count('plan', { hardMin: 2, hardMax: 2 }), EATEN_AGAIN)).toEqual([]);
    const three = planOf([{ base: 1, curry: SAMBAR }, { base: 2, curry: SAMBAR }, { base: 3, curry: SAMBAR }]);
    expect(judged(count('plan', { hardMin: 2, hardMax: 2 }), undefined, three)).toEqual([['hardMax', 3, 1]]);
    expect(judged(count('plan', { hardMin: 2, hardMax: 2 }), EATEN_AGAIN, three)).toEqual([]);
  });

  it('are counted in the one meal they are eaten at', () => {
    const two = planOf([{ base: 1 }, { base: 2, curry: SAMBAR }]);
    two[2] = { parts: [[3], [SAMBAR, 12], [], []] };
    expect(judged(count('slot', { hardMax: 1 }, { select: is('part', 2) }), EATEN_AGAIN, two)).toEqual([['hardMax', 2, 1]]);
  });

  it('are the same week for the same seed, with the dishes where they were fixed', () => {
    const pins: Pins = { 'monday-lunch': { 2: [SAMBAR] }, 'monday-dinner': { 2: [SAMBAR] } };
    const plan = () => planWeek({ library, parts: TEST_PARTS, constraints: [count('component', { hardMax: 1 })], leftovers: EATEN_AGAIN }, { seed: 3, pins, timeLimitMs: Infinity });
    const r = plan();
    expect(r.score.hard).toBe(0);
    expect(r.slots.filter((s) => s.parts[2].includes(SAMBAR)).map((s) => `${s.day}-${s.meal_slot}`)).toEqual(['monday-lunch', 'monday-dinner']);
    expect(plan().slots).toEqual(r.slots);
  });
});
