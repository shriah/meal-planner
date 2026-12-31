// Skipped meals: slots that are closed, so nothing is placed there and no constraint asks anything only they could give.
import { describe, expect, it } from 'vitest';
import type { Constraint, CountConstraint } from './constraints';
import { TRUE, all, is } from './matcher';
import { buildModel, fromPartSlots, planWeek } from './plan';
import { score } from './scorer';
import { component, placedIn, TEST_PARTS } from './test-utils';
import type { MealChoices } from './types';

const library = [1, 2, 3].map((id) => component('base', { id })).concat([11, 12].map((id) => component('curry', { id })), [31, 32].map((id) => component('extra', { id })));
const BASE = TEST_PARTS[0].id;
const skip = (scope: CountConstraint['scope'], ruleId = 7): Constraint =>
  ({ kind: 'count', id: `skip-${ruleId}`, label: 'skip', origin: 'rule', ruleId, select: TRUE, groupBy: 'slot', scope, bounds: { hardMax: 0 }, skips: true });
const atLeast = (id: string, select: CountConstraint['select'], groupBy: CountConstraint['groupBy'], hardMin = 1): Constraint =>
  ({ kind: 'count', id, label: id, origin: 'rule', select, groupBy, bounds: { hardMin } });
const plan = (constraints: Constraint[], opts: { meals?: MealChoices; seed?: number } = {}) =>
  planWeek({ library, parts: TEST_PARTS, constraints, meals: opts.meals }, { seed: opts.seed ?? 1, timeLimitMs: Infinity });

describe('skipped meals', () => {
  it('are returned empty in every part, with the rule that skipped them', () => {
    const { slots } = plan([skip({ days: ['monday'], meals: ['breakfast'] })], { meals: { 'friday-dinner': 'skip' } });
    expect(slots).toHaveLength(21);
    const none = Object.fromEntries(TEST_PARTS.map((p) => [p.id, []]));
    expect(slots.filter((s) => s.skipped)).toEqual([
      { day: 'monday', meal_slot: 'breakfast', parts: none, skipped: true, skippedBy: 7 },
      { day: 'friday', meal_slot: 'dinner', parts: none, skipped: true },
    ]);
  });

  it.each([1, 2, 3])('ask nothing of a daily, a several-day or a weekly minimum they alone could meet (seed %i)', (seed) => {
    const r = plan([
      skip({ days: ['monday', 'tuesday'] }),
      atLeast('daily', is('id', 1), 'day'),
      atLeast('two-days', is('id', 11), { days: 2 }),
      atLeast('tuesday-dinner', all(is('id', 31), is('day', 'tuesday'), is('meal', 'dinner')), 'plan'),
    ], { seed });
    expect(r.justifications.filter((j) => j.level === 'hard')).toEqual([]);
    expect(r.slots.filter((s) => s.skipped)).toHaveLength(6);
  });

  it('leave a minimum the other meals can still meet in force', () => {
    const constraints = [atLeast('daily', is('id', 1), 'day')];
    const slots = plan([], { meals: { 'monday-breakfast': 'skip' } }).slots.map((s) => (s.skipped ? s : { ...s, parts: { ...s.parts, [BASE]: [2] } }));
    const m = buildModel({ library, parts: TEST_PARTS, constraints, meals: { 'monday-breakfast': 'skip' } });
    expect(score(m, fromPartSlots(slots, TEST_PARTS), true).justifications.map((j) => j.group.day)).toEqual(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']);
  });

  it('a whole week skipped plans nothing and breaks nothing', () => {
    const r = plan([skip({ meals: ['breakfast', 'lunch', 'dinner'] }), atLeast('weekly', placedIn('base'), 'plan')]);
    expect(r.slots.every((s) => s.skipped)).toBe(true);
    expect(r.score.hard).toBe(0);
  });

  it('a choice wins over the rule, and only a choice against a rule is marked', () => {
    const { slots } = plan([skip({ meals: ['breakfast'] })], { meals: { 'monday-breakfast': 'plan', 'monday-lunch': 'plan', 'tuesday-breakfast': 'skip' } });
    const at = (day: string, meal: string) => slots.find((s) => s.day === day && s.meal_slot === meal)!;
    expect(at('monday', 'breakfast')).toMatchObject({ unskipped: true });
    expect(at('monday', 'breakfast').parts[BASE]).toHaveLength(1);
    expect(at('monday', 'lunch')).not.toHaveProperty('unskipped');
    expect(at('tuesday', 'breakfast')).not.toHaveProperty('skippedBy');
    expect(at('wednesday', 'breakfast').skippedBy).toBe(7);
  });

  it('a limit of no dishes that is not marked as a skip is still an impossible rule', () => {
    const never: Constraint = { kind: 'count', id: 'never', label: 'never', origin: 'rule', select: TRUE, groupBy: 'slot', bounds: { hardMax: 0 } };
    const r = plan([never]);
    expect(r.slots.some((s) => s.skipped)).toBe(false);
    expect(r.score.hard).toBeGreaterThan(0);
  });

  it('the same seed gives the same week', () => {
    const rules = [skip({ meals: ['breakfast'] })];
    expect(plan(rules, { seed: 4 }).slots).toEqual(plan(rules, { seed: 4 }).slots);
  });
});
