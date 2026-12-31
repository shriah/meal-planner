import { describe, expect, it } from 'vitest';
import type { Constraint, CountConstraint, RuleLevel } from './constraints';
import { all, is, oneOf, type Matcher } from './matcher';
import { buildModel as buildBare, type ModelInput } from './plan';
import { compareScore, compileModel as compileBare, lockNudge, score, type CompiledModel, type Score } from './scorer';
import { searchBudget } from './budget';
import { SAFETY_CAP_MS, broughtScore, chooseCandidate, compareBrought, type BroughtScore, clonePlan, solve as solveParts, type SolveOptions } from './solver';
import { capConstraints, component, hasTag, legacyOf, PART_OF_TYPE, tagsOf, partPinsOf, placedIn, planOf, slotOf, TEST_PARTS, type LegacyMeal, type LegacyPins } from './test-utils';
import { DAYS, MEALS, SLOT_COUNT, slotIndex, type ComponentLike, type PlanState } from './types';

// Every model here is built as a converted library's is: over TEST_PARTS, with the stored curry and subzi caps
// after the other constraints.
const buildModel = (input: Omit<ModelInput, 'parts'>) =>
  buildBare({ ...input, parts: TEST_PARTS, constraints: [...(input.constraints ?? []), ...capConstraints()] });
const compileModel = (library: readonly ComponentLike[], constraints: readonly Constraint[]) =>
  compileBare(library, [...constraints, ...capConstraints()], TEST_PARTS);
/** Solves with pins in today's terms; `plan` holds each meal in today's terms, `raw` the solver's own week. */
const solve = (m: CompiledModel, opts: Omit<SolveOptions, 'pins'> & { pins?: LegacyPins } = {}) => {
  const r = solveParts(m, { ...opts, pins: opts.pins && partPinsOf(opts.pins) });
  return { ...r, raw: r.plan, plan: r.plan.map(legacyOf) };
};

const library: ComponentLike[] = [
  ...[1, 2, 3, 4].map((id) => component('base', { id, category_id: 10 })),
  ...[11, 12, 13, 14, 15].map((id) => component('curry', { id, tags: tagsOf({ protein: [id === 15 ? 'fish' : 'dal'], dietary: [id === 15 ? 'non-veg' : 'veg'] }) })),
  ...[21, 22, 23, 24].map((id) => component('subzi', { id })),
  ...[31, 32].map((id) => component('extra', { id })),
];
const quick = { timeLimitMs: Infinity, maxIterations: 20_000 };

describe('solver', () => {
  it('is deterministic for a seed and varies across seeds', () => {
    const m = () => buildModel({ library });
    const a = solve(m(), { ...quick, seed: 7 }).plan;
    const b = solve(m(), { ...quick, seed: 7 }).plan;
    const c = solve(m(), { ...quick, seed: 8 }).plan;
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('gives the same plan for a seed whatever was solved before, even on a reused model', () => {
    // Rice (1) comes with extra 31 when the curry is 11: the conditional pair fills the per-meal caches.
    const pairs: Constraint[] = [{
      kind: 'pair', id: 'cond', label: 'Base 1 with 31 when curry 11', origin: 'rule', when: is('id', 1), of: is('id', 31),
      strength: 'must', inMeal: [all(placedIn('curry'), is('id', 11))],
    }];
    const fresh = solve(buildModel({ library, constraints: pairs }), { ...quick, seed: 5 });
    solve(buildModel({ library }), { ...quick, seed: 2 });
    const reused = buildModel({ library, constraints: pairs });
    solve(reused, { ...quick, seed: 9 });
    const again = solve(reused, { ...quick, seed: 5 });
    const after = solve(buildModel({ library, constraints: pairs }), { ...quick, seed: 5 });
    expect(again.plan).toEqual(fresh.plan);
    expect(after.plan).toEqual(fresh.plan);
    expect(again.score).toEqual(fresh.score);
  });

  it('always returns structurally valid slots', () => {
    const r = solve(buildModel({ library }), { ...quick, seed: 3 });
    expect(r.score.hard).toBe(0);
    for (const s of r.plan) {
      expect(library.find((c) => c.id === s.base)?.part_id).toBe(PART_OF_TYPE.base);
      if (s.curry !== undefined) expect(library.find((c) => c.id === s.curry)?.part_id).toBe(PART_OF_TYPE.curry);
      if (s.subzi !== undefined) expect(library.find((c) => c.id === s.subzi)?.part_id).toBe(PART_OF_TYPE.subzi);
      expect(new Set(s.extras).size).toBe(s.extras.length);
    }
  });

  it('never moves pinned values, even when they break a rule, and explains the break', () => {
    const noFish = { kind: 'count' as const, id: 'no-fish', label: 'No fish', origin: 'rule' as const, select: hasTag('protein', 'fish'), groupBy: 'slot' as const, bounds: { hardMax: 0 } };
    const r = solve(buildModel({ library, constraints: [noFish] }), {
      ...quick, seed: 1, pins: { 'friday-lunch': { base_id: 2, curry_id: 15 } },
    });
    const friday = r.plan[slotIndex('friday', 'lunch')];
    expect(friday).toMatchObject({ base: 2, curry: 15 });
    expect(r.score.hard).toBe(1);
    expect(r.score.justifications.filter((j) => j.level === 'hard')).toEqual([
      expect.objectContaining({ constraintId: 'no-fish', group: { day: 'friday', meal: 'lunch' } }),
    ]);
  });

  it('keeps a role pinned empty', () => {
    const wantCurry = { kind: 'count' as const, id: 'want-curry', label: 'Want a curry', origin: 'rule' as const, select: placedIn('curry'), groupBy: 'slot' as const, bounds: { hardMin: 1 } };
    const r = solve(buildModel({ library, constraints: [wantCurry] }), {
      ...quick, seed: 1, pins: { 'friday-lunch': { base_id: 2, curry_id: null } },
    });
    expect(r.plan[slotIndex('friday', 'lunch')]).toMatchObject({ base: 2, curry: undefined });
    expect(r.plan[slotIndex('friday', 'dinner')].curry).toBeDefined();
  });

  it('a locked meal is left alone', () => {
    // Every role of meal 0 is pinned, to a fish curry no rule allows and two extras that only cost: each
    // clean-up after the search (descent, re-pick, sweep, polish, retry) would change something if it could.
    const noFish = { kind: 'count' as const, id: 'no-fish', label: 'No fish', origin: 'rule' as const, select: hasTag('protein', 'fish'), groupBy: 'slot' as const, bounds: { hardMax: 0 } };
    const r = solve(buildModel({ library, constraints: [noFish] }), {
      ...quick, seed: 1, pins: { [`${DAYS[0]}-${MEALS[0]}`]: { base_id: 1, curry_id: 15, subzi_id: 21, extra_ids: [31, 32] } },
    });
    expect(r.plan[0]).toEqual({ base: 1, curry: 15, subzi: 21, extras: [31, 32] });
  });

  it('satisfies a weekly minimum the greedy generator could not express', () => {
    const fishTwice = { kind: 'count' as const, id: 'fish-2', label: 'Fish twice a week', origin: 'rule' as const, select: hasTag('protein', 'fish'), groupBy: 'plan' as const, bounds: { hardMin: 2 } };
    const r = solve(buildModel({ library, constraints: [fishTwice] }), { ...quick, seed: 5 });
    expect(r.score.hard).toBe(0);
    expect(r.plan.filter((s) => s.curry === 15).length).toBeGreaterThanOrEqual(2);
  });

  it('stops early on a plateau once every hard rule holds', () => {
    const r = solve(buildModel({ library }), { timeLimitMs: Infinity, maxIterations: 1_000_000, plateauIterations: 500, seed: 2 });
    expect(r.stats.stopReason).toBe('plateau');
    expect(r.stats.iterations).toBeLessThan(1_000_000);
  });

  describe('a base with a must pairing', () => {
    // Base 1 is always served with curry 11; curry 11's own rule keeps it out of every meal, but it
    // gives way when 11 comes with its base.
    const constraints = [
      { kind: 'pair' as const, id: 'pair-1-11', label: 'Base 1 with curry 11', origin: 'rule' as const, when: is('id', 1), of: is('id', 11), strength: 'must' as const },
      { kind: 'count' as const, id: 'exclude-11', label: 'Never plan curry 11', origin: 'rule' as const, select: is('id', 11), groupBy: 'slot' as const, bounds: { hardMax: 0 }, level: 'dish' as const, owner: 11 },
    ];

    it.each([1, 2, 3, 4, 5])('plans the base, always with its curry (seed %i)', (seed) => {
      const r = solve(buildModel({ library, constraints }), { ...quick, seed });
      expect(r.score.hard).toBe(0);
      const withBase = r.plan.filter((s) => s.base === 1);
      expect(withBase.length).toBeGreaterThanOrEqual(1);
      for (const s of withBase) expect(s.curry).toBe(11);
    });

    it('keeps a pinned curry over the pairing and reports the pairing once', () => {
      const r = solve(buildModel({ library, constraints }), { ...quick, seed: 1, pins: { 'monday-lunch': { base_id: 1, curry_id: 12 } } });
      expect(r.plan[slotIndex('monday', 'lunch')]).toMatchObject({ base: 1, curry: 12 });
      const hard = r.score.justifications.filter((j) => j.level === 'hard');
      expect(hard).toHaveLength(1);
      expect(hard[0]).toMatchObject({ constraintId: 'pair-1-11', group: { componentId: 11 } });
    });
  });

  describe('a pair naming several candidates', () => {
    const lib: ComponentLike[] = [component('base', { id: 1 }), ...library.filter((c) => c.part_id !== PART_OF_TYPE.base)];
    const want: Constraint = { kind: 'pair', id: 'pair-1', label: 'Base 1 with 11 or 12', origin: 'rule', when: is('id', 1), of: oneOf('id', [11, 12]), strength: 'must' };

    it('bringing places one candidate of a want', () => {
      const r = solve(buildModel({ library: lib, constraints: [want] }), { ...quick, seed: 1 });
      expect(r.score.hard).toBe(0);
      for (const s of r.plan) expect([11, 12]).toContain(s.curry);
    });

    it('a want of two allowed candidates plans both over a week', () => {
      const r = solve(buildModel({ library: lib, constraints: [want] }), { ...quick, seed: 1 });
      expect(r.score.hard).toBe(0);
      const curries = new Set(r.plan.map((s) => s.curry));
      expect(curries).toContain(11);
      expect(curries).toContain(12);
    });

    it('a candidate the week forbids is passed over', () => {
      // Curry 12's own rule keeps it out of every meal; it gives way to a unit, as a dish's "never planned
      // automatically" does, so only the choice between the candidates keeps it out.
      const never11: Constraint = { kind: 'count', id: 'exclude-11', label: 'Never plan curry 11', origin: 'rule', select: is('id', 11), groupBy: 'slot', bounds: { hardMax: 0 }, level: 'dish', owner: 11 };
      const r = solve(buildModel({ library: lib, constraints: [want, never11] }), { ...quick, seed: 1 });
      expect(r.score.hard).toBe(0);
      for (const s of r.plan) expect(s.curry).toBe(12);
    });

    it('broughtScore ranks a candidate under its limit ahead of one over it', () => {
      // Curry 11 is limited to once a week and already planned with base 2; the limit gives way to a
      // brought dish, so the hard score is the same for both candidates and only the limit's rank tells
      // them apart.
      const once11: Constraint = { kind: 'count', id: 'once-11', label: 'Curry 11 once a week', origin: 'rule', select: is('id', 11), groupBy: 'plan', bounds: { hardMax: 1 }, level: 'frequency' };
      const m = buildModel({ library, constraints: [want, once11] });
      const plan: PlanState = planOf();
      plan[slotIndex('monday', 'lunch')] = slotOf({ base: 2, curry: 11 });
      const slot = slotIndex('tuesday', 'lunch');
      const withCurry = (curry: number) => {
        const p = clonePlan(plan);
        p[slot] = slotOf({ base: 1, curry });
        return broughtScore(m, p, slot, curry);
      };
      expect(withCurry(11).hard).toBe(withCurry(12).hard);
      expect(compareBrought(withCurry(12), withCurry(11))).toBeLessThan(0);
      expect(withCurry(11).limits).toBe(1);
      expect(withCurry(12).limits).toBe(0);
    });

    it("broughtScore ranks a candidate over its limit ahead of one outside its own meals", () => {
      // A dish's days and meals (overrides) outrank its limits: curry 11 is over its
      // once-a-week limit, curry 12 is kept to lunch and dinner and this is breakfast.
      const once11: Constraint = { kind: 'count', id: 'once-11', label: 'Curry 11 once a week', origin: 'rule', select: is('id', 11), groupBy: 'plan', bounds: { hardMax: 1 }, level: 'frequency' };
      const meals12: Constraint = { kind: 'count', id: 'meals-12', label: 'Curry 12 at lunch and dinner', origin: 'rule', select: is('id', 12), groupBy: 'slot', scope: { meals: ['breakfast'] }, bounds: { hardMax: 0 }, level: 'dish', owner: 12 };
      const m = buildModel({ library, constraints: [want, once11, meals12] });
      const plan: PlanState = planOf();
      plan[slotIndex('monday', 'lunch')] = slotOf({ base: 2, curry: 11 });
      const slot = slotIndex('tuesday', 'breakfast');
      const withCurry = (curry: number) => {
        const p = clonePlan(plan);
        p[slot] = slotOf({ base: 1, curry });
        return broughtScore(m, p, slot, curry);
      };
      expect(compareBrought(withCurry(11), withCurry(12))).toBeLessThan(0);
      expect(withCurry(12).overrides).toBe(1);
    });

    it('a candidate with its own Always pairing is chosen too, and brings its side', () => {
      const brings31: Constraint = { kind: 'pair', id: 'pair-11', label: 'Curry 11 with extra 31', origin: 'rule', when: is('id', 11), of: is('id', 31), strength: 'must' };
      const r = solve(buildModel({ library: lib, constraints: [want, brings31] }), { ...quick, seed: 1 });
      expect(r.score.hard).toBe(0);
      const curries = new Set(r.plan.map((s) => s.curry));
      expect(curries).toContain(11);
      expect(curries).toContain(12);
      for (const s of r.plan) if (s.curry === 11) expect(s.extras).toContain(31);
    });

    describe('frequent and rare candidates', () => {
      const libByFrequency = lib.map((c) => (c.id === 11 ? { ...c, frequency: 'frequent' as const } : c.id === 12 ? { ...c, frequency: 'rare' as const } : c));
      const frequencyRules: Constraint[] = [
        { kind: 'prefer', id: 'prefer-frequent', label: 'Prefer frequent dishes', origin: 'rule', select: is('frequency', 'frequent'), weight: -1, level: 'dish' },
        { kind: 'prefer', id: 'avoid-rare', label: 'Avoid rare dishes', origin: 'rule', select: is('frequency', 'rare'), weight: 1, level: 'dish' },
      ];
      const curryCounts = (constraints: Constraint[]) => {
        const r = solve(buildModel({ library: libByFrequency, constraints }), { ...quick, seed: 1 });
        expect(r.score.hard).toBe(0);
        const count = (id: number) => r.plan.filter((s) => s.curry === id).length;
        return { frequent: count(11), rare: count(12) };
      };

      it('a frequent candidate is chosen more often than a rare one', () => {
        const { frequent, rare } = curryCounts([want, ...frequencyRules]);
        expect(rare).toBeGreaterThan(0);
        expect(frequent).toBeGreaterThan(2 * rare);
      });

      it('a frequent candidate is chosen more often than a rare one when the frequency prefers give way to asked sides', () => {
        // The defaults as compiled since frequency rules give way to every brought dish: all three on 'ask'.
        const askRules: Constraint[] = [
          ...frequencyRules.map((c) => ({ ...c, level: 'frequency' as const })),
          { kind: 'prefer', id: 'sides-only-when-asked', label: 'sides', origin: 'rule', select: oneOf('part', [2, 3, 4]), weight: 2, level: 'frequency' },
        ];
        const { frequent, rare } = curryCounts([want, ...askRules]);
        expect(rare).toBeGreaterThan(0);
        expect(frequent).toBeGreaterThan(2 * rare);
      });

      it('a rare candidate of a base planned twice a week is still planned in some weeks', () => {
        // Base 1 is pinned at Tuesday and Thursday lunch (slots 4 and 10) and allowed nowhere else; it
        // always brings normal curry 11 or rare curry 12. Sides come only when asked for, at a cost high
        // enough that construction does not leave 11 or 12 in other meals to sway the choice.
        const lib2: ComponentLike[] = library.map((c) => (c.id === 12 ? { ...c, frequency: 'rare' as const } : c));
        const notElsewhere = (id: string, scope: { days?: (typeof DAYS)[number][]; meals?: (typeof MEALS)[number][] }): Constraint => (
          { kind: 'count', id, label: id, origin: 'rule', select: is('id', 1), groupBy: 'slot', scope, bounds: { hardMax: 0 } });
        const constraints: Constraint[] = [
          want,
          ...frequencyRules,
          { kind: 'prefer', id: 'sides-only-when-asked', label: 'sides', origin: 'rule', select: oneOf('part', [2, 3, 4]), weight: 20, level: 'frequency' },
          notElsewhere('base-1-days', { days: DAYS.filter((d) => d !== 'tuesday' && d !== 'thursday') }),
          notElsewhere('base-1-meals', { meals: ['breakfast', 'dinner'] }),
        ];
        const pins = { 'tuesday-lunch': { base_id: 1 }, 'thursday-lunch': { base_id: 1 } };
        let normal = 0;
        let rare = 0;
        for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
          const r = solve(buildModel({ library: lib2, constraints }), { ...quick, seed, pins });
          expect(r.score.hard).toBe(0);
          for (const s of r.plan) {
            if (s.base !== 1) continue;
            if (s.curry === 11) normal++;
            if (s.curry === 12) rare++;
          }
        }
        expect(normal + rare).toBe(16);
        expect(rare).toBeGreaterThan(0);
        expect(normal).toBeGreaterThan(rare);
      });

      it('without frequency rules candidates alternate evenly', () => {
        const { frequent, rare } = curryCounts([want]);
        expect(Math.abs(frequent - rare)).toBeLessThanOrEqual(1);
      });
    });

    it('two overlapping wants plan a dish both name', () => {
      const overlap: Constraint = { kind: 'pair', id: 'pair-2', label: 'Base 1 with 12 or 13', origin: 'rule', when: is('id', 1), of: oneOf('id', [12, 13]), strength: 'must' };
      const r = solve(buildModel({ library: lib, constraints: [want, overlap] }), { ...quick, seed: 1 });
      expect(r.score.hard).toBe(0);
      for (const s of r.plan) expect(s.curry).toBe(12);
    });

    it('bringing stops when two dishes bring each other', () => {
      const constraints: Constraint[] = [
        { kind: 'pair', id: 'a', label: '11 with 21', origin: 'rule', when: is('id', 11), of: is('id', 21), strength: 'must' },
        { kind: 'pair', id: 'b', label: '21 with 11', origin: 'rule', when: is('id', 21), of: is('id', 11), strength: 'must' },
      ];
      const r = solve(buildModel({ library, constraints }), { ...quick, seed: 1, pins: { 'monday-lunch': { curry_id: 11 } } });
      expect(r.plan[slotIndex('monday', 'lunch')]).toMatchObject({ curry: 11, subzi: 21 });
      for (const s of r.plan) if (s.curry === 11) expect(s.subzi).toBe(21);
    });
  });

  describe('a pair that waits for a curry', () => {
    // Base 1 always comes with extras 31 and 32, filling a cap of 2 extras a meal; a curry is wanted at every
    // meal. With curry 11, base 1 also comes with extra 33, which would break the cap.
    const lib: ComponentLike[] = [
      component('base', { id: 1 }), component('base', { id: 2 }),
      ...[11, 12, 13].map((id) => component('curry', { id })),
      ...[31, 32, 33].map((id) => component('extra', { id })),
    ];
    const comes = (of: number, inMeal?: Matcher[]): Constraint => ({
      kind: 'pair', id: `pair-${of}`, label: `Base 1 with ${of}`, origin: 'rule', when: is('id', 1), of: is('id', of), strength: 'must', ...(inMeal && { inMeal }),
    });
    const given: Constraint[] = [
      comes(31), comes(32),
      { kind: 'count', id: 'cap', label: 'At most 2 extras', origin: 'rule', select: placedIn('extra'), groupBy: 'slot', bounds: { hardMax: 2 } },
      { kind: 'count', id: 'curry', label: 'A curry at every meal', origin: 'rule', select: placedIn('curry'), groupBy: 'slot', bounds: { hardMin: 1 } },
    ];
    const papad = comes(33, [all(placedIn('curry'), is('id', 11))]);

    it("a curry's chance is the same with and without a conditional link whose side breaks a limit", () => {
      for (const seed of [1, 2, 3]) {
        const without = solve(buildModel({ library: lib, constraints: given }), { ...quick, seed });
        const withLink = solve(buildModel({ library: lib, constraints: [...given, papad] }), { ...quick, seed });
        expect(withLink.plan.map((s) => [s.base, s.curry])).toEqual(without.plan.map((s) => [s.base, s.curry]));
        expect(withLink.plan.some((s) => s.base === 1 && s.curry === 11)).toBe(true);
        // The side that cannot fit is left out and reported as a soft problem, never a hard one.
        expect(withLink.score.hard).toBe(0);
        for (const s of withLink.plan) expect(s.extras.length).toBeLessThanOrEqual(2);
        expect(withLink.score.justifications).toContainEqual(expect.objectContaining({ constraintId: 'pair-33', level: 'soft' }));
      }
    });
  });

  describe('a conditional side refused for a hard rule that later stops applying', () => {
    // Base 1 comes with extra 33 when the curry is 11, but 33 is never on a day with 34, which base 2 (avoided,
    // so the search replaces it) always brings. 33 is refused while a base 2 meal shares the day; once that
    // meal changes, 33 fits again.
    const lib: ComponentLike[] = [
      ...[1, 2, 3, 4, 5, 6].map((id) => component('base', { id })),
      ...[11, 12, 13].map((id) => component('curry', { id })),
      ...[33, 34, 35].map((id) => component('extra', { id })),
    ];
    const constraints: Constraint[] = [
      { kind: 'pair', id: 'pair-33', label: 'Base 1 with 33 when 11', origin: 'rule', when: is('id', 1), of: is('id', 33), strength: 'must', inMeal: [all(placedIn('curry'), is('id', 11))] },
      { kind: 'pair', id: 'pair-34', label: 'Base 2 with 34', origin: 'rule', when: is('id', 2), of: is('id', 34), strength: 'must' },
      { kind: 'count', id: 'apart', label: '33 never on a day with 34', origin: 'rule', select: is('id', 33), when: { exists: is('id', 34) }, groupBy: 'day', bounds: { hardMax: 0 } },
      { kind: 'count', id: 'curry', label: 'A curry at every meal', origin: 'rule', select: placedIn('curry'), groupBy: 'slot', bounds: { hardMin: 1 } },
      { kind: 'prefer', id: 'avoid-2', label: 'Avoid base 2', origin: 'rule', select: is('id', 2), weight: 1 },
      { kind: 'prefer', id: 'sides', label: 'Extras only when asked', origin: 'rule', select: placedIn('extra'), weight: 2, level: 'frequency' },
    ];

    it('is brought where it fits by the end', () => {
      // Seeds where, without a retry, some base 1 and curry 11 meal ends without 33 although 33 fits.
      for (const seed of [16, 17, 20, 25]) {
        const m = buildModel({ library: lib, constraints });
        const { plan, raw } = solve(m, { ...quick, seed });
        plan.forEach((s, i) => {
          if (s.base !== 1 || s.curry !== 11 || s.extras.includes(33)) return;
          const withSide = clonePlan(raw);
          withSide[i] = slotOf({ ...s, extras: [...s.extras, 33] });
          expect(score(m, withSide).hard, `seed ${seed}, slot ${i}`).toBeGreaterThan(score(m, raw).hard);
        });
      }
    });
  });

  it('fills every slot', () => {
    const r = solve(buildModel({ library }), { ...quick, seed: 4 });
    expect(r.plan.filter((s) => s.base !== undefined)).toHaveLength(SLOT_COUNT);
  });
});

describe('lockNudge', () => {
  // Rice (1) comes with Papad (6) when the curry is Sambar (2); with `both`, also when the subzi is Beans (4).
  const lib: ComponentLike[] = [
    component('base', { id: 1 }), component('base', { id: 7 }),
    component('curry', { id: 2 }), component('curry', { id: 3 }),
    component('subzi', { id: 4 }), component('subzi', { id: 5 }),
    component('extra', { id: 6 }),
  ];
  const curryIs = (id: number) => all(placedIn('curry'), is('id', id));
  const subziIs = (id: number) => all(placedIn('subzi'), is('id', id));
  const papad = (inMeal: Matcher[], p: Partial<Constraint> = {}): Constraint =>
    ({ kind: 'pair', id: 'papad', label: 'Rice with Papad', origin: 'rule', when: is('id', 1), of: is('id', 6), strength: 'must', ...(inMeal.length && { inMeal }), ...p }) as Constraint;
  const slot = slotIndex('monday', 'lunch');
  const lunch = (s: Partial<LegacyMeal>): PlanState => {
    const plan = planOf();
    plan[slot] = slotOf(s);
    return plan;
  };

  it('lockNudge charges a locked Papad meal whose curry is not Sambar', () => {
    const m = compileModel(lib, [papad([curryIs(2)])]);
    expect(lockNudge(m, lunch({ base: 1, curry: 3, extras: [6] }), slot, [6])).toBe(10);
    expect(lockNudge(m, lunch({ base: 1, extras: [6] }), slot, [6])).toBe(10);
    expect(lockNudge(m, lunch({ base: 1, curry: 2, extras: [6] }), slot, [6])).toBe(0);
    // Only a locked candidate pulls.
    expect(lockNudge(m, lunch({ base: 1, curry: 3, extras: [6] }), slot, [])).toBe(0);
  });

  it('charges a base that does not bring the locked dish more than one that brings it with its condition unmet', () => {
    const m = compileModel(lib, [papad([curryIs(2)])]);
    // Base 7 brings nothing: one cost for the wrong base and one for the condition the right base waits for,
    // whatever the meal's curry, so a wrong base is not pulled toward Sambar.
    expect(lockNudge(m, lunch({ base: 7, curry: 3, extras: [6] }), slot, [6])).toBe(20);
    expect(lockNudge(m, lunch({ base: 7, curry: 2, extras: [6] }), slot, [6])).toBe(20);
    expect(lockNudge(m, lunch({ base: 1, curry: 3, extras: [6] }), slot, [6])).toBe(10);
    expect(lockNudge(m, lunch({ base: 1, curry: 2, extras: [6] }), slot, [6])).toBe(0);
  });

  it('pulls toward a base that always brings the locked dish, and charges that base nothing', () => {
    const m = compileModel(lib, [papad([])]);
    expect(lockNudge(m, lunch({ base: 7, curry: 3, extras: [6] }), slot, [6])).toBe(10);
    expect(lockNudge(m, lunch({ base: 1, curry: 3, extras: [6] }), slot, [6])).toBe(0);
  });

  it('pulls nowhere when no base brings the locked dish', () => {
    const m = compileModel(lib, [papad([], { when: is('id', 2) })]);
    expect(lockNudge(m, lunch({ base: 7, curry: 3, extras: [6] }), slot, [6])).toBe(0);
    expect(lockNudge(m, lunch({ base: 1, curry: 3, extras: [6] }), slot, [6])).toBe(0);
  });

  it('a locked Papad pulls a free base to Rice, which always brings it', () => {
    const pins = { 'monday-lunch': { extra_ids: [6] } };
    for (const seed of [1, 2, 3]) {
      const r = solve(buildModel({ library: lib, constraints: [papad([])] }), { ...quick, seed, pins });
      expect(r.plan[slot]).toMatchObject({ base: 1 });
    }
  });

  it("charges a softer link's cost", () => {
    const m = compileModel(lib, [papad([curryIs(2)], { strength: 'prefer', cost: 6 })]);
    expect(lockNudge(m, lunch({ base: 1, curry: 3, extras: [6] }), slot, [6])).toBe(6);
  });

  it('with a curry and a subzi part, one cost until both are met', () => {
    const m = compileModel(lib, [papad([curryIs(2), subziIs(4)])]);
    expect(lockNudge(m, lunch({ base: 1, curry: 3, subzi: 5, extras: [6] }), slot, [6])).toBe(10);
    expect(lockNudge(m, lunch({ base: 1, curry: 2, subzi: 5, extras: [6] }), slot, [6])).toBe(10);
    expect(lockNudge(m, lunch({ base: 1, curry: 3, subzi: 4, extras: [6] }), slot, [6])).toBe(10);
    expect(lockNudge(m, lunch({ base: 1, curry: 2, subzi: 4, extras: [6] }), slot, [6])).toBe(0);
  });

  it('a locked Papad makes Sambar win the locked meal over a softer pull away from it', () => {
    const avoidSambar: Constraint = { kind: 'prefer', id: 'avoid', label: 'Avoid Sambar', origin: 'rule', select: is('id', 2), weight: 4 };
    const curryEveryMeal: Constraint = { kind: 'count', id: 'curry', label: 'A curry at every meal', origin: 'rule', select: placedIn('curry'), groupBy: 'slot', bounds: { hardMin: 1 } };
    const pins = { 'monday-lunch': { base_id: 1, extra_ids: [6] } };
    for (const seed of [1, 2, 3]) {
      const r = solve(buildModel({ library: lib, constraints: [papad([curryIs(2)]), avoidSambar, curryEveryMeal] }), { ...quick, seed, pins });
      expect(r.plan[slot]).toMatchObject({ base: 1, curry: 2 });
      expect(r.score.hard).toBe(0);
    }
  });
});

describe('replace move (a part with no cap)', () => {
  // Every meal must hold exactly one extra; extra 31 costs 3 and extra 32 nothing. Removing 31 alone breaks the
  // must and adding 32 first breaks the one-extra limit, so only swapping 31 for 32 improves. A high temperature
  // makes construction pick 31 in some meals; the search is skipped.
  const lib: ComponentLike[] = [component('base', { id: 1 }), component('base', { id: 2 }), component('extra', { id: 31 }), component('extra', { id: 32 })];
  const extras = (id: string, bounds: CountConstraint['bounds']): Constraint =>
    ({ kind: 'count', id, label: id, origin: 'rule', select: placedIn('extra'), groupBy: 'slot', bounds, level: 'rule' });
  const constraints: Constraint[] = [
    extras('one-extra', { hardMin: 1, hardMax: 1 }),
    { kind: 'prefer', id: 'avoid-31', label: 'avoid-31', origin: 'rule', select: is('id', 31), weight: 3, level: 'frequency' },
  ];
  const run = (seed: number, repairRounds?: number) =>
    solve(buildModel({ library: lib, constraints }), { seed, timeLimitMs: Infinity, maxIterations: 0, temperature: 100, ...(repairRounds !== undefined && { repairRounds }) });
  const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

  it('construction leaves the costly extra in some meal, and with no repair round it stays', () => {
    expect(SEEDS.some((seed) => run(seed, 0).plan.some((s) => s.extras.includes(31)))).toBe(true);
  });

  it.each(SEEDS)('swaps every costly extra for the cheaper one (seed %i)', (seed) => {
    const r = run(seed);
    expect(r.score.hard).toBe(0);
    for (const s of r.plan) expect(s.extras).toEqual([32]);
  });

  it('the repair loop ends on its own below the bound, and stops at the bound', () => {
    for (const seed of SEEDS) {
      // A round that keeps a swap is followed by one that keeps nothing.
      const r = run(seed);
      expect(r.stats.repairRounds).toBeLessThanOrEqual(2);
      // With one round allowed, the loop stops after it even though it kept something.
      expect(run(seed, 1).stats.repairRounds).toBe(1);
    }
    expect(SEEDS.some((seed) => run(seed).stats.repairRounds === 2)).toBe(true);
  });
});

describe('add move (a part with no cap)', () => {
  // Every meal must hold extra 32 of eight. Construction samples one extra a meal, and the search is skipped, so most
  // meals are left without it; no change, swap or removal of a dish they hold can add it.
  const lib: ComponentLike[] = [component('base', { id: 1 }), component('base', { id: 2 }), ...Array.from({ length: 8 }, (_, i) => component('extra', { id: 31 + i }))];
  const constraints: Constraint[] = [
    { kind: 'count', id: 'has-32', label: 'has-32', origin: 'rule', select: is('id', 32), groupBy: 'slot', bounds: { hardMin: 1 }, level: 'rule' },
  ];
  const run = (seed: number, repairRounds?: number) =>
    solve(buildModel({ library: lib, constraints }), { seed, timeLimitMs: Infinity, maxIterations: 0, constructionSample: 1, ...(repairRounds !== undefined && { repairRounds }) });
  const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

  it('with no repair round the wanted extra is missing from some meals', () => {
    for (const seed of SEEDS) expect(run(seed, 0).score.hard).toBeGreaterThan(0);
  });

  it.each(SEEDS)('one round adds it to every meal, and the same way each time (seed %i)', (seed) => {
    const r = run(seed, 1);
    expect(r.score.hard).toBe(0);
    for (const s of r.plan) expect(s.extras).toEqual([32]);
    expect(run(seed, 1).plan).toEqual(r.plan);
  });

  it('stops on its own below the bound', () => {
    for (const seed of SEEDS) expect(run(seed).stats.repairRounds).toBeLessThanOrEqual(2);
  });
});

describe('links inside a part with no cap', () => {
  const extras = [31, 32, 33].map((id) => component('extra', { id }));
  const lib: ComponentLike[] = [component('base', { id: 1 }), component('base', { id: 2 }), ...extras];
  const link = (from: number, to: number): Constraint => ({ kind: 'pair', id: `${from}-${to}`, label: `${from}-${to}`, origin: 'rule', when: is('id', from), of: is('id', to), strength: 'must' });
  const avoid: Constraint = { kind: 'prefer', id: 'avoid', label: 'avoid', origin: 'rule', select: placedIn('extra'), weight: 2, level: 'frequency' };

  // Were each exempt as brought by the other, neither would cost anything and neither could go.
  it('two dishes that bring each other are left out when nothing asks for them', () => {
    const many: ComponentLike[] = [...Array.from({ length: 14 }, (_, i) => component('base', { id: 1 + i })), ...extras];
    const vary = (id: string, groupBy: CountConstraint['groupBy'], max: number): Constraint =>
      ({ kind: 'count', id, label: id, origin: 'rule', select: placedIn('base'), groupBy, bounds: { softMax: 1 }, costs: { max }, level: 'frequency' });
    const constraints = [link(31, 32), link(32, 31), avoid, vary('variety', 'component', 2), vary('spacing', ['component', { days: 2 }], 3)];
    for (let seed = 1; seed <= 20; seed++) {
      const r = solve(buildModel({ library: many, constraints }), { seed, timeLimitMs: Infinity });
      expect(r.score.hard).toBe(0);
      expect(r.plan.flatMap((s) => s.extras)).toEqual([]);
    }
  });

  it('a dish and the one it brings leave together', () => {
    const wanted: Constraint = { kind: 'count', id: 'some', label: 'some', origin: 'rule', select: is('id', 31), groupBy: 'plan', bounds: { hardMin: 2 }, level: 'rule' };
    const r = solve(buildModel({ library: lib, constraints: [link(31, 32), avoid, wanted] }), { ...quick, seed: 1 });
    expect(r.score.hard).toBe(0);
    expect(r.plan.filter((s) => s.extras.length).map((s) => [...s.extras].sort())).toEqual([[31, 32], [31, 32]]);
  });
});

describe('compareBrought', () => {
  const b = (hard: number, overrides: number, limits: number, soft: number): BroughtScore => ({ hard, overrides, limits, soft });
  it('orders tiers', () => {
    expect(compareBrought(b(0, 1, 0, 0), b(0, 0, 5, 9))).toBeGreaterThan(0);
    expect(compareBrought(b(0, 0, 1, 0), b(0, 0, 0, 999))).toBeGreaterThan(0);
    expect(compareBrought(b(1, 0, 0, 0), b(0, 9, 9, 9))).toBeGreaterThan(0);
  });
  it('soft breaks ties as before', () => {
    expect(compareBrought(b(0, 1, 1, 3), b(0, 1, 1, 5))).toBeLessThan(0);
  });
});

describe('chooseCandidate', () => {
  const tie = () => ({ hard: 0, soft: 0 });
  const used: Record<number, number> = { 1: 3, 2: 2 };
  const pick = (weights: Record<number, number>) =>
    chooseCandidate([1, 2], 0, tie, (id) => used[id], 0, (id) => weights[id], () => 0);

  it('picks the lowest weighted use among equal scores', () => {
    // 1: 3 × 2^0 = 3; 2: 2 × 2^1 = 4.
    expect(pick({ 1: 0, 2: 1 })).toBe(1);
  });

  it('a weight every candidate shares does not change the pick, even past the bound on w', () => {
    expect(pick({ 1: 2, 2: 3 })).toBe(1);
    expect(pick({ 1: 20, 2: 21 })).toBe(1);
  });

  it('bounds how far apart two candidates are weighted', () => {
    // A spread of 5 counts as 4: 1: 3 × 2^0 = 3; 2: 0.25 × 2^4 = 4.
    const rarely: Record<number, number> = { 1: 3, 2: 0.25 };
    expect(chooseCandidate([1, 2], 0, tie, (id) => rarely[id], 0, (id) => ({ 1: 0, 2: 5 })[id]!, () => 0)).toBe(1);
    // A spread of 3 is kept: 2: 0.25 × 2^3 = 2.
    expect(chooseCandidate([1, 2], 0, tie, (id) => rarely[id], 0, (id) => ({ 1: 0, 2: 3 })[id]!, () => 0)).toBe(2);
  });
});

describe('repair loop', () => {
  // Mirrors TEST_LIBRARY in src/rule-cases/library.ts (ids, roles, order).
  // The rule-case test library and the default rules, written out here because planner files may not import
  // the rules module. Their levels are fixtures, not compileRules' exactly (variety and spacing are `dish`
  // here, `frequency` in compileRules). On seed 4
  // the search used to stop on a plateau with Pongal (1) on Wednesday and Thursday, one change from
  // the best week.
  const lib: ComponentLike[] = [
    ...[1, 2, 3, 4, 5, 6, 7].map((id) => component('base', { id, frequency: 'normal' })),
    ...[8, 9, 10, 11].map((id) => component('curry', { id, frequency: 'normal' })),
    ...[12, 13].map((id) => component('subzi', { id, frequency: 'normal' })),
    ...[14, 15, 16, 17, 18].map((id) => component('extra', { id, frequency: 'normal' })),
  ];
  const BASES = lib.filter((c) => c.part_id === PART_OF_TYPE.base).map((c) => c.id);
  const dishes = oneOf('part', [1, 2, 3]);
  const rule = (c: Omit<CountConstraint, 'kind' | 'origin'>): CountConstraint => ({ kind: 'count', origin: 'rule', ...c });
  const prefer = (id: string, select: Matcher, weight: number, level: RuleLevel): Constraint => ({ kind: 'prefer', id, label: id, origin: 'rule', select, weight, level });
  const defaults: Constraint[] = [
    ...(['breakfast', 'lunch', 'dinner'] as const).map((meal, i) => rule({
      id: `extras-${meal}`, label: `extras-${meal}`, select: placedIn('extra'), groupBy: 'slot',
      scope: { meals: [meal] }, bounds: { hardMax: [2, 3, 2][i] }, level: 'dish',
    })),
    rule({ id: 'variety', label: 'variety', select: dishes, groupBy: 'component', bounds: { softMax: 1 }, costs: { min: 2, max: 2 }, level: 'dish' }),
    rule({ id: 'spacing', label: 'spacing', select: dishes, groupBy: ['component', { days: 2 }], bounds: { softMax: 1 }, costs: { min: 3, max: 3 }, level: 'dish' }),
    prefer('sides-only-when-asked', oneOf('part', [2, 3, 4]), 2, 'frequency'),
    prefer('prefer-frequent', is('frequency', 'frequent'), -1, 'dish'),
    prefer('avoid-rare', is('frequency', 'rare'), 1, 'dish'),
  ];
  const budget = { timeLimitMs: Infinity, maxIterations: 20_000, plateauIterations: 3000 };
  const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
  const mealName = (i: number) => `${DAYS[Math.floor(i / MEALS.length)]}-${MEALS[i % MEALS.length]}`;

  /** The first single change of a base that gives a hard-0 score strictly below `current`, if any. */
  const improvingBaseChange = (m: CompiledModel, plan: PlanState, current: Score, skip: readonly number[] = []): string | undefined => {
    const p = clonePlan(plan);
    for (let i = 0; i < SLOT_COUNT; i++) {
      if (skip.includes(i)) continue;
      const was = p[i].parts[0];
      const old = was[0];
      for (const b of BASES) {
        if (b === old) continue;
        p[i].parts[0] = [b];
        const s = score(m, p);
        p[i].parts[0] = was;
        if (s.hard === 0 && compareScore(s, current) < 0) {
          return `${mealName(i)}: base ${old} -> ${b} gives soft ${s.soft} (plan has hard ${current.hard}, soft ${current.soft})`;
        }
      }
    }
    return undefined;
  };

  it.each(SEEDS)('returns a plan no single base change improves (seed %i)', (seed) => {
    const m = buildModel({ library: lib, constraints: defaults });
    const r = solve(m, { ...budget, seed });
    expect(improvingBaseChange(m, r.raw, r.score)).toBeUndefined();
  });

  it('keeps pinned bases even when changing one would help', () => {
    // The same base twice on Monday costs spacing; changing either would help, but both are pinned.
    const m = buildModel({ library: lib, constraints: defaults });
    const pins = { 'monday-breakfast': { base_id: 1 }, 'monday-lunch': { base_id: 1 } };
    const r = solve(m, { ...budget, seed: 4, pins });
    const pinned = [slotIndex('monday', 'breakfast'), slotIndex('monday', 'lunch')];
    for (const i of pinned) expect(r.plan[i].base).toBe(1);
    expect(improvingBaseChange(m, r.raw, r.score)).toMatch(/^monday-(breakfast|lunch)/);
    expect(improvingBaseChange(m, r.raw, r.score, pinned)).toBeUndefined();
  });

  it.each(SEEDS)('keeps a base with its unit curry and leaves the curry nowhere else (seed %i)', (seed) => {
    // Base 1 must come with curry 11, and curry 11 is never planned on its own, so a curry 11 left
    // behind when a base 1 was changed would break a hard rule.
    const pairing: Constraint[] = [
      { kind: 'pair', id: 'pair-1-11', label: 'Base 1 with curry 11', origin: 'rule', when: is('id', 1), of: is('id', 11), strength: 'must' },
      rule({ id: 'exclude-11', label: 'Never plan curry 11', select: is('id', 11), groupBy: 'slot', bounds: { hardMax: 0 }, level: 'dish', owner: 11 }),
    ];
    const r = solve(buildModel({ library: lib, constraints: [...defaults, ...pairing] }), { ...budget, seed });
    expect(r.score.hard).toBe(0);
    expect(r.plan.some((s) => s.base === 1)).toBe(true);
    for (const s of r.plan) {
      if (s.base === 1) expect(s.curry).toBe(11);
      else expect(s.curry).not.toBe(11);
    }
  });

  it('a second round can improve: a side polish drops makes room for a base descent could not take', () => {
    // Monday breakfast's base is locked and its extras are free; Monday lunch's base is free; every other meal
    // is locked. Extra 31 is slightly liked, base 2 is liked most, base 3 next. 31 and base 3 together cost a
    // little, 31 and base 2 together a lot. Construction adds 31 at breakfast, then takes base 3 at lunch;
    // by then 31 costs more than it gives. Round 1: descent cannot take base 2 while 31 stays; polish drops
    // 31. Only round 2's descent can then take base 2. Extra 32 is avoided, so the replace move has no cheaper
    // extra to swap 31 for and polish is what drops it.
    const lunch = slotIndex('monday', 'lunch');
    const breakfast = slotIndex('monday', 'breakfast');
    const pins: LegacyPins = {};
    for (let i = 0; i < SLOT_COUNT; i++) {
      if (i === breakfast) pins[mealName(i) as keyof LegacyPins] = { base_id: 1, curry_id: null, subzi_id: null };
      else if (i === lunch) pins[mealName(i) as keyof LegacyPins] = { curry_id: null, subzi_id: null, extra_ids: [] };
      else pins[mealName(i) as keyof LegacyPins] = { base_id: 4, curry_id: null, subzi_id: null, extra_ids: [] };
    }
    const together = (id: string, other: number, cost: number) => rule({
      id, label: id, select: oneOf('id', [31, other]), groupBy: 'plan', bounds: { softMax: 1 }, costs: { min: cost, max: cost }, level: 'dish',
    });
    const constraints: Constraint[] = [
      prefer('like-31', is('id', 31), -1, 'dish'),
      prefer('avoid-32', is('id', 32), 5, 'dish'),
      prefer('like-2', is('id', 2), -12, 'dish'),
      prefer('like-3', is('id', 3), -10, 'dish'),
      together('31-with-3', 3, 3),
      together('31-with-2', 2, 100),
    ];
    const run = (repairRounds: number) => solve(buildModel({ library, constraints }), { seed: 1, pins, timeLimitMs: Infinity, maxIterations: 0, temperature: 0.1, repairRounds });
    const one = run(1);
    const two = run(2);
    expect(one.stats.repairRounds).toBe(1);
    expect(one.plan[breakfast].extras).toEqual([]);
    expect(one.plan[lunch].base).toBe(3);
    expect(two.plan[lunch].base).toBe(2);
    expect(compareScore(two.score, one.score)).toBeLessThan(0);
  });

  it('a side retry brings back and sweep drops again is retried once, so the rounds end', () => {
    // Monday breakfast: base 1 and curry 11 locked, extras free; every other meal locked. Base 1 brings extra 31
    // when the curry is 11, and 31 brings extra 32; a meal holds at most one extra. The search is blind to 31
    // (brought only by the conditional pair), so 31 and 32 look fine to it; the normal score sees two extras.
    // Each round sweep drops 31, polish drops 32 (no longer asked for), and retry brings both back at no cost
    // to the search score. Retry remembers the meal, so the loop ends; without that it would run every round.
    const breakfast = slotIndex('monday', 'breakfast');
    const pins: LegacyPins = {};
    for (let i = 0; i < SLOT_COUNT; i++) {
      pins[mealName(i) as keyof LegacyPins] = i === breakfast
        ? { base_id: 1, curry_id: 11, subzi_id: null }
        : { base_id: 4, curry_id: null, subzi_id: null, extra_ids: [] };
    }
    const constraints: Constraint[] = [
      { kind: 'pair', id: 'cond', label: 'Base 1 with 31 when curry 11', origin: 'rule', when: is('id', 1), of: is('id', 31), strength: 'prefer', cost: 1, inMeal: [all(placedIn('curry'), is('id', 11))] },
      { kind: 'pair', id: 'plain', label: '31 with 32', origin: 'rule', when: is('id', 31), of: is('id', 32), strength: 'prefer', cost: 1 },
      rule({ id: 'one-extra', label: 'one-extra', select: placedIn('extra'), groupBy: 'slot', bounds: { hardMax: 1 }, level: 'rule' }),
      prefer('sides-only-when-asked', placedIn('extra'), 2, 'frequency'),
    ];
    const r = solve(buildModel({ library, constraints }), { seed: 1, pins, timeLimitMs: Infinity, maxIterations: 0 });
    expect(r.stats.repairRounds).toBeLessThanOrEqual(3);
    expect(r.score.hard).toBe(0);
  });

  it('a want re-pick picks again brings back a swept side once, so the rounds end', () => {
    // As above, with extras 33 and 34 and a link from base 1 to either, and room for two extras. Retry brings
    // 31 and 32 back once; after that, re-picking the link's extra also brings them back (the same week to the
    // search) and sweep and polish drop them again. Re-pick remembers the want, so the loop ends.
    const lib = [...library, component('extra', { id: 33 }), component('extra', { id: 34 })];
    const breakfast = slotIndex('monday', 'breakfast');
    const pins: LegacyPins = {};
    for (let i = 0; i < SLOT_COUNT; i++) {
      pins[mealName(i) as keyof LegacyPins] = i === breakfast
        ? { base_id: 1, curry_id: 11, subzi_id: null }
        : { base_id: 4, curry_id: null, subzi_id: null, extra_ids: [] };
    }
    const constraints: Constraint[] = [
      { kind: 'pair', id: 'either', label: 'Base 1 with 33 or 34', origin: 'rule', when: is('id', 1), of: oneOf('id', [33, 34]), strength: 'prefer', cost: 1 },
      { kind: 'pair', id: 'cond', label: 'Base 1 with 31 when curry 11', origin: 'rule', when: is('id', 1), of: is('id', 31), strength: 'prefer', cost: 1, inMeal: [all(placedIn('curry'), is('id', 11))] },
      { kind: 'pair', id: 'plain', label: '31 with 32', origin: 'rule', when: is('id', 31), of: is('id', 32), strength: 'prefer', cost: 1 },
      rule({ id: 'two-extras', label: 'two-extras', select: placedIn('extra'), groupBy: 'slot', bounds: { hardMax: 2 }, level: 'rule' }),
      prefer('sides-only-when-asked', placedIn('extra'), 2, 'frequency'),
    ];
    const r = solve(buildModel({ library: lib, constraints }), { seed: 1, pins, timeLimitMs: Infinity, maxIterations: 0 });
    expect(r.stats.repairRounds).toBeLessThanOrEqual(3);
    expect(r.score.hard).toBe(0);
  });

  it('runs the repair loop in full even once the time limit has passed; only the round count bounds it', () => {
    const run = (o: { timeLimitMs: number; maxIterations?: number }) => SEEDS.map((seed) => solve(buildModel({ library: lib, constraints: defaults }), { seed, ...o }));
    const late = run({ timeLimitMs: 0 });
    const unhurried = run({ timeLimitMs: Infinity, maxIterations: 0 });
    // Both skip the search; the repair loop then runs the same rounds either way.
    late.forEach((l, k) => {
      expect(l.plan).toEqual(unhurried[k].plan);
      expect(l.stats.repairRounds).toBe(unhurried[k].stats.repairRounds);
      expect(l.stats.repairRounds).toBeGreaterThan(1);
    });
  });

  describe('search budget', () => {
    it('uses the search budget by default', () => {
      const m = buildModel({ library });
      const budget = searchBudget(m);
      expect(solve(m, { seed: 1 }).stats.iterations).toBeLessThanOrEqual(budget.maxIterations);
      // A hard rule no library can meet: the plateau stop never applies, so the budget is what ends the search.
      const impossible: Constraint = {
        kind: 'count', id: 'impossible', label: 'Fifty fish a week', origin: 'rule', select: hasTag('protein', 'fish'),
        groupBy: 'plan', bounds: { hardMin: 50 },
      };
      const hard = buildModel({ library, constraints: [impossible] });
      const r = solve(hard, { seed: 1 });
      expect(r.stats.stopReason).toBe('iterations');
      expect(r.stats.iterations).toBe(searchBudget(hard).maxIterations);
    });

    it('gives the same week whatever the time limit', () => {
      const a = solve(buildModel({ library }), { seed: 3 });
      const b = solve(buildModel({ library }), { seed: 3, timeLimitMs: 60_000 });
      expect(a.plan).toEqual(b.plan);
      expect(a.stats.iterations).toBe(b.stats.iterations);
    });

    it('a search that has converged when the deadline passes reports plateau, not time', () => {
      const r = solve(buildModel({ library }), { seed: 1, timeLimitMs: 0, plateauIterations: 0 });
      expect(r.stats.stopReason).toBe('plateau');
    });

    it('the cap stops the search', () => {
      expect(SAFETY_CAP_MS).toBe(10_000);
      expect(solve(buildModel({ library }), { seed: 1, timeLimitMs: 0 }).stats.stopReason).toBe('time');
      expect(solve(buildModel({ library }), { seed: 1 }).stats.stopReason).not.toBe('time');
    });
  });
});
