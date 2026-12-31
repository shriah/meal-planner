import { describe, expect, it } from 'vitest';
import { is, TRUE, type WeekPartPins } from '@/planner';
import type { RuleSpecInput } from '@/rules';
import { planFromData, type PlanningInput, type PlanningOptions } from '@/services/plan-generation';
import type { ComponentRecord } from '@/types/component';
import { COMPARE_SEED, makeCompare } from './compare';
import { capRecords, TEST_PART, withParts } from '@/services/test-input';

const dish = (id: number, name: string, type: keyof typeof TEST_PART): ComponentRecord => ({ id, name, part_id: TEST_PART[type], tags: {}, created_at: '' });
const library = [dish(1, 'Pulao', 'base'), dish(2, 'Paneer', 'curry'), dish(3, 'Dal', 'curry'), dish(4, 'Rajma', 'curry')];
// With the curry and subzi caps every library has: without them a meal may hold several curries.
const data = withParts({ library, categories: [], rules: capRecords() });
const run = async (input: PlanningInput, opts: PlanningOptions) => planFromData(input, opts);
const exclude = (match: unknown) => ({ template: 'exclude', params: { match } }) as unknown as RuleSpecInput;

describe('makeCompare', () => {
  it('moves an excluded dish out and flags the changed slots as touched by the rule', async () => {
    const c = await makeCompare(data, undefined, run)(exclude(is('id', 2)), 'No paneer');
    // Paneer (2) in the Curry (2) or Subzi (3) part.
    const hasPaneer = (s: (typeof c.before.slots)[number]) => s.parts[2].includes(2) || s.parts[3].includes(2);
    expect(c.before.slots.filter(hasPaneer).length).toBeGreaterThan(0);
    expect(c.after.slots.some(hasPaneer)).toBe(false);
    expect(c.changes.length).toBeGreaterThan(0);
    const removed = c.changes.filter((x) => x.before.includes('Paneer') && !x.after.includes('Paneer'));
    expect(removed.length).toBeGreaterThan(0);
    expect(removed.every((x) => x.touchedByRule)).toBe(true);
    expect(c.identical).toBe(false);
    expect(c.worse).toBe(false);
  });

  it('reports identical when the draft matches nothing', async () => {
    const c = await makeCompare(data, undefined, run)(exclude(is('id', 999)), 'Nothing');
    expect(c.identical).toBe(true);
    expect(c.changes).toEqual([]);
    expect(c.worse).toBe(false);
  });

  it('reports worse, with the new hard problems, when the draft cannot be met', async () => {
    const c = await makeCompare(data, undefined, run)(exclude(TRUE), 'No food');
    expect(c.worse).toBe(true);
    expect(c.newHardProblems.length).toBeGreaterThan(0);
    expect(c.newHardProblems.every((p) => p.level === 'hard')).toBe(true);
  });

  it('runs both plans with the same seed and pins, and the draft only in the second', async () => {
    const calls: { input: PlanningInput; opts: PlanningOptions }[] = [];
    const spy = async (input: PlanningInput, opts: PlanningOptions) => { calls.push({ input, opts }); return planFromData(input, opts); };
    const pins: WeekPartPins = { 'monday-lunch': { 1: [1] } };
    await makeCompare(data, { pins }, spy)(exclude(is('id', 2)), 'No paneer');
    expect(calls).toHaveLength(2);
    expect(calls[0].opts).toEqual({ seed: COMPARE_SEED, pins });
    expect(calls[1].opts).toEqual({ seed: COMPARE_SEED, pins });
    expect(calls[0].input.rules).toEqual(data.rules);
    expect(calls[1].input.rules).toEqual([...data.rules, expect.objectContaining({ id: -1, enabled: true, name: 'No paneer' })]);
  });

  it('marks a dish as touched by a stored-style rule still naming its component type', async () => {
    const c = await makeCompare(data, undefined, run)(exclude(is('componentType', 'curry')), 'No curry');
    const removed = c.changes.filter((x) => x.before.includes('Paneer') && !x.after.includes('Paneer'));
    expect(removed.length).toBeGreaterThan(0);
    expect(removed.every((x) => x.touchedByRule)).toBe(true);
  });

  it('marks a dish as touched by a rule over its part', async () => {
    // The draft names the Curry part (id 2).
    const c = await makeCompare(data, undefined, run)(exclude(is('part', 2)), 'No curry');
    const removed = c.changes.filter((x) => x.before.includes('Paneer') && !x.after.includes('Paneer'));
    expect(removed.length).toBeGreaterThan(0);
    expect(removed.every((x) => x.touchedByRule)).toBe(true);
  });
});
