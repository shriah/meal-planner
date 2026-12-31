// Regression suite on the real seed library: rule shapes the planner must satisfy.
// Iteration budgets (not wall-clock) keep results deterministic regardless of machine load.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { materializePooriSeed, materializeSeedComponents, type SeedCategoryLookup } from '@/db/seed-data';
import type { Constraint, CountConstraint, PairConstraint } from './constraints';
import { all, is, not, oneOf, type Matcher } from './matcher';
import { planWeek as planParts, type ModelInput } from './plan';
import { explain } from './scorer';
import { capConstraints, dishHasTag, hasTag, legacySlot, PART_OF_TYPE, partPinsOf, placedIn, tagsOf, TEST_PARTS, type LegacyPins, type LegacySlot } from './test-utils';
import type { ComponentLike } from './types';
import type { SolveOptions } from './solver';

// Whole weeks are planned for real, several to a test, which takes seconds on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

/** Plans over TEST_PARTS with pins in today's terms; the week comes back in today's stored terms. */
const planWeek = (input: Omit<ModelInput, 'parts'>, opts: Omit<SolveOptions, 'pins'> & { pins?: LegacyPins } = {}) => {
  const r = planParts({ ...input, parts: TEST_PARTS }, { ...opts, pins: opts.pins && partPinsOf(opts.pins) });
  return { ...r, slots: r.slots.map(legacySlot) };
};
type Planned = ReturnType<typeof planWeek>;

const CAT = {
  base: { 'rice-based': 1, 'bread-based': 2, other: 3 },
  extra: { liquid: 11, crunchy: 12, condiment: 13, dairy: 14, sweet: 15 },
} satisfies SeedCategoryLookup;

// The seed's dishes as the converter gives them: each in its type's TEST_PARTS part, with its base or extra category
// and its tags in the test tag groups.
const library: ComponentLike[] = [...materializeSeedComponents(CAT), materializePooriSeed(CAT)].map((c, i) => ({
  id: 100 + i,
  name: c.name,
  part_id: PART_OF_TYPE[c.componentType!],
  ...((c.base_category_id ?? c.extra_category_id) != null && { category_id: c.base_category_id ?? c.extra_category_id }),
  tags: tagsOf({ dietary: c.dietary_tags, protein: c.protein_tag ? [c.protein_tag] : [], regional: c.regional_tags, occasion: c.occasion_tags }),
  frequency: i % 7 === 0 ? 'frequent' : i % 11 === 0 ? 'rare' : 'normal',
}));
const byName = (name: string) => {
  const c = library.find((x) => x.name === name);
  if (!c) throw new Error(`no seed component "${name}"`);
  return c;
};
const nameOf = (id: number) => library.find((c) => c.id === id)?.name;

const SEEDS = [1, 2, 3, 4, 5];
const BUDGET = { timeLimitMs: Infinity, maxIterations: 40_000, plateauIterations: 4000 };
const rule = (c: Omit<CountConstraint, 'kind' | 'origin'>): CountConstraint => ({ kind: 'count', origin: 'rule', ...c });
// The default rules every library is seeded with (src/rules/defaults.ts), as constraints, since the
// planner cannot import the rules module.
const prefer = (id: string, select: Matcher, weight: number): Constraint => ({ kind: 'prefer', id, label: id, origin: 'rule', select, weight });
const dishes = oneOf('part', [1, 2, 3]);
const DEFAULTS: Constraint[] = [
  ...(['breakfast', 'lunch', 'dinner'] as const).map((meal, i) => rule({
    id: `default:extras-${meal}`, label: `extras-${meal}`, select: all(placedIn('extra')), groupBy: 'slot',
    scope: { meals: [meal] }, bounds: { hardMax: [2, 3, 2][i] },
  })),
  rule({ id: 'default:want-curry', label: 'want-curry', select: placedIn('curry'), groupBy: 'slot', bounds: { softMin: 1 }, costs: { min: 5, max: 5 } }),
  rule({ id: 'default:want-subzi', label: 'want-subzi', select: placedIn('subzi'), groupBy: 'slot', bounds: { softMin: 1 }, costs: { min: 5, max: 5 } }),
  rule({ id: 'default:variety', label: 'variety', select: dishes, groupBy: 'component', bounds: { softMax: 1 }, costs: { min: 2, max: 2 } }),
  rule({ id: 'default:spacing', label: 'spacing', select: dishes, groupBy: ['component', { days: 2 }], bounds: { softMax: 1 }, costs: { min: 3, max: 3 } }),
  prefer('default:extra-cost', placedIn('extra'), 1),
  prefer('default:frequent', is('frequency', 'frequent'), -1),
  prefer('default:rare', is('frequency', 'rare'), 1),
  ...capConstraints(),
];
const run = (constraints: CountConstraint[], seed: number, pins?: LegacyPins) =>
  planWeek({ library, constraints: [...DEFAULTS, ...constraints] }, { ...BUDGET, seed, pins });
const hardOf = (r: Planned) => r.justifications.filter((j) => j.level === 'hard').map((j) => explain(j, { component: nameOf }));
const ids = (r: Planned, pick: (s: LegacySlot) => (number | undefined)[]) => r.slots.flatMap(pick).filter((x): x is number => x !== undefined);

// The current defaults as planner-level fixtures. Their levels are not compileRules' exactly (compileRules
// puts variety and spacing on `frequency`; here they are `dish`): default rules give way to unit members,
// "sides only when asked" also to asked-for sides.
const CURRENT_DEFAULTS: Constraint[] = [
  ...(['breakfast', 'lunch', 'dinner'] as const).map((meal, i) => rule({
    id: `default:extras-${meal}`, label: `extras-${meal}`, select: all(placedIn('extra')), groupBy: 'slot',
    scope: { meals: [meal] }, bounds: { hardMax: [2, 3, 2][i] }, level: 'dish',
  })),
  rule({ id: 'default:variety', label: 'variety', select: dishes, groupBy: 'component', bounds: { softMax: 1 }, costs: { min: 2, max: 2 }, level: 'dish' }),
  rule({ id: 'default:spacing', label: 'spacing', select: dishes, groupBy: ['component', { days: 2 }], bounds: { softMax: 1 }, costs: { min: 3, max: 3 }, level: 'dish' }),
  { ...prefer('default:sides-only-when-asked', oneOf('part', [2, 3, 4]), 2), level: 'frequency' } as Constraint,
  { ...prefer('default:prefer-frequent', is('frequency', 'frequent'), -1), level: 'dish' } as Constraint,
  { ...prefer('default:avoid-rare', is('frequency', 'rare'), 1), level: 'dish' } as Constraint,
  ...capConstraints(),
];

describe('planner scenarios (seed library)', () => {
  it.each(SEEDS)('default rules alone: every meal is filled and no hard rule breaks (seed %i)', (seed) => {
    const r = run([], seed);
    expect(hardOf(r)).toEqual([]);
    expect(r.slots).toHaveLength(21);
  });

  it.each(SEEDS)('weekly minimum: at least 6 dal curries (seed %i)', (seed) => {
    const r = run([rule({ id: 'dal-6', label: 'Dal curries this week', select: all(placedIn('curry'), hasTag('protein', 'dal')), groupBy: 'plan', bounds: { hardMin: 6 } })], seed);
    expect(hardOf(r)).toEqual([]);
    const dal = new Set(library.filter((c) => dishHasTag(c, 'protein', 'dal')).map((c) => c.id));
    expect(ids(r, (s) => [s.curry_id]).filter((id) => dal.has(id)).length).toBeGreaterThanOrEqual(6);
  });

  it.each(SEEDS)('a later role constrains an earlier one: Chicken Curry needs a rice base (seed %i)', (seed) => {
    const chicken = byName('Chicken Curry').id;
    const r = run([
      rule({ id: 'chicken-rice', label: 'Chicken Curry needs a rice base', select: all(placedIn('base'), is('category', CAT.base['rice-based'])), groupBy: 'slot', when: { exists: is('id', chicken) }, bounds: { hardMin: 1 } }),
      rule({ id: 'chicken-twice', label: 'Chicken Curry twice', select: is('id', chicken), groupBy: 'plan', bounds: { hardMin: 2 } }),
    ], seed);
    expect(hardOf(r)).toEqual([]);
    for (const s of r.slots.filter((x) => x.curry_id === chicken)) {
      expect(library.find((c) => c.id === s.base_id)?.category_id).toBe(CAT.base['rice-based']);
    }
  });

  it.each(SEEDS)('spacing: the same curry never within 3 days (seed %i)', (seed) => {
    const r = run([rule({ id: 'spacing', label: 'Same curry within 3 days', select: placedIn('curry'), groupBy: ['component', { days: 3 }], bounds: { hardMax: 1 } })], seed);
    expect(hardOf(r)).toEqual([]);
  });

  it.each(SEEDS)('cap: at most 2 non-veg dishes per week (seed %i)', (seed) => {
    const r = run([rule({ id: 'nonveg', label: 'Non-veg this week', select: hasTag('dietary', 'non-veg'), groupBy: 'plan', bounds: { hardMax: 2 } })], seed);
    expect(hardOf(r)).toEqual([]);
  });

  it.each(SEEDS)('composition: exclude, allowed meals, require-with and a lock together (seed %i)', (seed) => {
    const idli = byName('Idli').id;
    const r = run([
      rule({ id: 'no-fish', label: 'No fish', select: hasTag('protein', 'fish'), groupBy: 'slot', bounds: { hardMax: 0 } }),
      rule({ id: 'idli-breakfast', label: 'Idli only at breakfast', select: all(is('id', idli), oneOf('meal', ['lunch', 'dinner'])), groupBy: 'slot', bounds: { hardMax: 0 } }),
      rule({ id: 'rice-liquid', label: 'Rice meals need a liquid extra', select: all(placedIn('extra'), is('category', CAT.extra.liquid)), groupBy: 'slot', when: { exists: all(placedIn('base'), is('category', CAT.base['rice-based'])) }, bounds: { hardMin: 1 } }),
    ], seed, { 'monday-breakfast': { base_id: idli } });
    expect(hardOf(r)).toEqual([]);
    expect(r.slots.find((s) => s.day === 'monday' && s.meal_slot === 'breakfast')?.base_id).toBe(idli);
  });

  it('conflicting rules: returns the best plan and names exactly the rule it had to break', () => {
    const r = run([
      rule({ id: 'fish-friday', label: 'Fish on Friday lunch', select: hasTag('protein', 'fish'), groupBy: 'slot', scope: { days: ['friday'], meals: ['lunch'] }, bounds: { hardMin: 1 } }),
      rule({ id: 'no-nonveg', label: 'No non-veg', select: hasTag('dietary', 'non-veg'), groupBy: 'slot', bounds: { hardMax: 0 } }),
    ], 1);
    expect(r.score.hard).toBe(1);
    expect(hardOf(r)).toHaveLength(1);
    expect(hardOf(r)[0]).toMatch(/^(Fish on Friday lunch|No non-veg): on Friday lunch has/);
  });

  it.each(SEEDS)('variety under the seeded meal windows: no dish on the same or next day, every meal has a curry (seed %i)', (seed) => {
    const notAt = (id: string, select: CountConstraint['select'], meals: ('breakfast' | 'lunch' | 'dinner')[]) =>
      rule({ id, label: id, select: all(select, not(oneOf('meal', meals))), groupBy: 'slot', bounds: { hardMax: 0 } });
    const r = run([
      notAt('other', is('category', CAT.base.other), ['breakfast', 'dinner']),
      notAt('rice', is('category', CAT.base['rice-based']), ['lunch']),
      notAt('bread', is('category', CAT.base['bread-based']), ['dinner']),
    ], seed);
    expect(hardOf(r)).toEqual([]);
    expect(r.slots.every((s) => s.curry_id !== undefined)).toBe(true);
    const daysUsed = new Map<number, number[]>();
    for (const s of r.slots) {
      const day = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].indexOf(s.day);
      for (const id of [s.base_id, s.curry_id, s.subzi_id]) if (id !== undefined) daysUsed.set(id, [...(daysUsed.get(id) ?? []), day]);
    }
    for (const [id, days] of daysUsed) {
      days.forEach((d, i) => { if (i > 0) expect(d - days[i - 1], `${nameOf(id)} on days ${days}`).toBeGreaterThan(1); });
    }
  });

  it('produces different plans for different seeds', () => {
    const plans = SEEDS.map((seed) => JSON.stringify(run([], seed).slots));
    expect(new Set(plans).size).toBe(SEEDS.length);
  });

  describe('a base and the dishes paired with it (Pongal with Sambar and Coconut Chutney)', () => {
    const WEEKS = [1, 2, 3, 4, 5, 6, 7, 8];
    const pongal = byName('Pongal').id;
    const sambar = byName('Sambar').id;
    const chutney = byName('Coconut Chutney').id;
    const rasam = byName('Rasam').id;
    const pair = (id: string, when: Matcher, component: number, extra: Partial<PairConstraint> = {}): PairConstraint =>
      ({ kind: 'pair', id, label: id, origin: 'rule', when, of: is('id', component), strength: 'must', ...extra });
    // Sambar's own rule: lunch only. It gives way when Sambar comes with Pongal.
    const sambarLunchOnly = rule({
      id: 'owned:sambar-meals', label: 'Sambar only at lunch', select: all(is('id', sambar), not(oneOf('meal', ['lunch']))),
      groupBy: 'slot', bounds: { hardMax: 0 }, owner: sambar, level: 'dish',
    });
    // Sambar's "never planned automatically" (exclusionRule, as compileRules compiles it).
    const sambarNeverAuto = rule({
      id: 'owned:sambar-exclude', label: 'Sambar never planned automatically', select: is('id', sambar),
      groupBy: 'slot', bounds: { hardMax: 0 }, owner: sambar, level: 'dish',
    });
    const plan = (constraints: Constraint[], seed: number, opts: object = BUDGET) =>
      planWeek({ library, constraints: [...CURRENT_DEFAULTS, sambarLunchOnly, ...constraints] }, { ...opts, seed });
    const always = [pair('pongal-sambar', is('id', pongal), sambar), pair('pongal-chutney', is('id', pongal), chutney)];
    const pongalSlots = (r: Planned) => r.slots.filter((s) => s.base_id === pongal);
    const isOther = (s: LegacySlot) => library.find((c) => c.id === s.base_id)?.category_id === CAT.base.other;
    // The same weeks with no pairings: a pairing should not make its base much more (or less) common.
    const baseline = { pongal: 0, other: 0 };
    beforeAll(() => {
      for (const seed of WEEKS) {
        const r = plan([], seed);
        baseline.pongal += pongalSlots(r).length;
        baseline.other += r.slots.filter(isOther).length;
      }
    }, 30_000);
    const noPairing = () => baseline;
    const expectNearBaseline = (total: number) => {
      expect(total).toBeGreaterThanOrEqual(4);
      expect(total).toBeLessThanOrEqual(1.5 * noPairing().pongal);
    };

    it('Always: Pongal is planned, every Pongal meal holds both, no hard rule breaks', () => {
      let total = 0;
      for (const seed of WEEKS) {
        const r = plan([sambarNeverAuto, ...always], seed);
        expect(hardOf(r), `seed ${seed}`).toEqual([]);
        for (const s of pongalSlots(r)) {
          expect(s.curry_id, `seed ${seed} ${s.day} ${s.meal_slot}`).toBe(sambar);
          expect(s.extra_ids, `seed ${seed} ${s.day} ${s.meal_slot}`).toContain(chutney);
        }
        total += pongalSlots(r).length;
      }
      expectNearBaseline(total);
    });

    it('Usually: Pongal is planned, though Sambar is never planned automatically', () => {
      const usually = always.map((p) => ({ ...p, strength: 'prefer' as const, cost: 10 }));
      const total = WEEKS.reduce((n, seed) => n + pongalSlots(plan([sambarNeverAuto, ...usually], seed)).length, 0);
      expectNearBaseline(total);
    });

    it('a pairing scoped to breakfast makes a unit only at breakfast', () => {
      let breakfasts = 0;
      for (const seed of WEEKS) {
        // A lunch Pongal with another curry is not a broken pairing. The breakfast Pongal is pinned (curry
        // left free): a best week has no second Pongal, so without the pin no breakfast would test the unit.
        const r = plan([pair('pongal-sambar', is('id', pongal), sambar, { scope: { meals: ['breakfast'] } })], seed, {
          ...BUDGET, pins: { 'monday-breakfast': { base_id: pongal }, 'monday-lunch': { base_id: pongal, curry_id: rasam } },
        });
        expect(hardOf(r), `seed ${seed}`).toEqual([]);
        expect(r.slots.find((s) => s.day === 'monday' && s.meal_slot === 'breakfast'), `seed ${seed}`).toMatchObject({ base_id: pongal, curry_id: sambar });
        expect(r.slots.find((s) => s.day === 'monday' && s.meal_slot === 'lunch'), `seed ${seed}`).toMatchObject({ base_id: pongal, curry_id: rasam });
        for (const s of pongalSlots(r).filter((x) => x.meal_slot === 'breakfast')) {
          expect(s.curry_id, `seed ${seed} ${s.day}`).toBe(sambar);
          breakfasts++;
        }
      }
      expect(breakfasts).toBeGreaterThan(0);
    });

    it('a pairing to a base category makes a unit for every base in it', () => {
      const other = all(placedIn('base'), is('category', CAT.base.other));
      let total = 0;
      for (const seed of WEEKS) {
        const r = plan([pair('other-sambar', other, sambar)], seed);
        expect(hardOf(r), `seed ${seed}`).toEqual([]);
        for (const s of r.slots.filter(isOther)) {
          expect(s.curry_id, `seed ${seed} ${nameOf(s.base_id)} ${s.day} ${s.meal_slot}`).toBe(sambar);
        }
        total += r.slots.filter(isOther).length;
      }
      // The category's bases are still planned about as often as with no pairing.
      expect(total).toBeGreaterThanOrEqual(0.5 * noPairing().other);
    });

    it('a stored conflict (a second Always curry) still plans Pongal with Sambar', () => {
      let total = 0;
      for (const seed of WEEKS) {
        const r = plan([...always, pair('pongal-rasam', is('id', pongal), rasam)], seed);
        expect(hardOf(r), `seed ${seed}`).toEqual([]);
        for (const s of pongalSlots(r)) expect(s.curry_id, `seed ${seed} ${s.day} ${s.meal_slot}`).toBe(sambar);
        total += pongalSlots(r).length;
      }
      expectNearBaseline(total);
    });

    it('the default planning time still reaches a plateau', () => {
      const r = plan(always, 1, {});
      expect(r.stats.stopReason).toBe('plateau');
    });
  });
});
