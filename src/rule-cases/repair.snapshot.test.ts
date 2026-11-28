// Pins the exact weeks the planner gives at its default budget, so reworking its post-search clean-up can be shown to
// change nothing. Plain slot data, seeds 1-8. Time never ends a search here, so a slow machine cannot change a snapshot.
import { describe, expect, it } from 'vitest';
import { planWeek, type PartSlot, type PlannerPart } from '@/planner';
import { compileRules } from '@/rules';
import { CASE_PARTS } from './library';
import { ALL_CASES } from './cases';
import { knownIds, libraryFor, recordsOf, rulePartsOf } from './run';
import { seededConstraints, seededLibrary } from './seeded-library';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const LONG = { timeout: 10 * 60 * 1000 };
/**
 * A meal in the shape the weeks were snapshotted in: one dish of the first three parts (Base, Curry, Subzi) and the
 * dishes of the fourth (Extras), the parts taken in meal order. Throws when a meal does not fit that shape.
 */
function toLegacySlot(s: PartSlot, parts: readonly PlannerPart[]) {
  const [base, curry, subzi, extra] = parts.map((p) => p.id);
  const one = (partId: number, required: boolean): number | undefined => {
    const ids = s.parts[partId] ?? [];
    if (ids.length > 1) throw new Error(`a legacy slot holds one dish in part ${partId}, got ${ids.length}`);
    if (required && ids.length === 0) throw new Error(`part ${partId} of ${s.day}-${s.meal_slot} is empty`);
    return ids[0];
  };
  const curryId = one(curry, false);
  const subziId = one(subzi, false);
  return {
    day: s.day,
    meal_slot: s.meal_slot,
    base_id: one(base, true) as number,
    ...(curryId !== undefined ? { curry_id: curryId } : {}),
    ...(subziId !== undefined ? { subzi_id: subziId } : {}),
    extra_ids: [...(s.parts[extra] ?? [])],
  };
}
// The weeks in today's stored shape, as they were snapshotted.
const legacyWeek = (slots: PartSlot[], parts: readonly PlannerPart[]) => slots.map((s) => toLegacySlot(s, parts));
const CASE_IDS = ['when-curry-brings', 'when-curry-retried-after-polish', 'when-curry-lock-nudge', 'limit-ranks-a-links-dishes'];

describe('repair: today\'s weeks', () => {
  it('seeded library, defaults and three links', LONG, () => {
    const library = seededLibrary();
    const constraints = seededConstraints(library, true);
    expect(SEEDS.map((seed) => legacyWeek(planWeek({ library, parts: CASE_PARTS, constraints }, { seed, timeLimitMs: Infinity }).slots, CASE_PARTS))).toMatchSnapshot();
  });

  it('rule cases that exercise the clean-up', LONG, () => {
    const weeks = CASE_IDS.map((id) => {
      const c = ALL_CASES.find((x) => x.id === id);
      if (!c) throw new Error(`no rule case ${id}`);
      const lib = libraryFor(c);
      const { constraints } = compileRules(recordsOf(c, c.rules(lib), c.given?.(lib) ?? []), knownIds(lib), rulePartsOf(lib));
      return { id, weeks: SEEDS.map((seed) => legacyWeek(planWeek({ library: lib.dishes, parts: lib.parts, constraints }, { seed, pins: c.pins, timeLimitMs: Infinity }).slots, lib.parts)) };
    });
    expect(weeks).toMatchSnapshot();
  });

  it('seeded library, defaults only', LONG, () => {
    const library = seededLibrary();
    const constraints = seededConstraints(library, false);
    expect(SEEDS.map((seed) => legacyWeek(planWeek({ library, parts: CASE_PARTS, constraints }, { seed, timeLimitMs: Infinity }).slots, CASE_PARTS))).toMatchSnapshot();
  });
});
