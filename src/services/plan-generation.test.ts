import { describe, expect, it } from 'vitest';
import { is } from '@/planner';
import { dayRule, defaultRules, exclusionRule, linkRule as buildLink, type RuleRecord } from '@/rules';
import type { ComponentRecord } from '@/types/component';
import type { WeeklyPlan } from '@/types/plan';
import type { PartRecord } from '@/types/part';
import { legacyPartIds } from '@/db/parts';
import { upgradeSlot, type LegacyPlanSlot } from '@/db/plan-upgrade';
import { broughtByBase, diffPlans, explainPlan, mealsPlannedAgainst, missingDishIds, NO_PARTS_MESSAGE, pairedSides, planFromData, slotConflicts, type PlanningInput } from './plan-generation';
import { capRecords, TEST_PART_RECORDS, withParts, TEST_PART } from './test-input';
import { TEST_RULE_PARTS } from '@/rules/test-parts';

// The converted parts, ids 1 to 4 (Base, Curry, Subzi, Extras), as link targets.
const LINK_TARGET = {
  base_dish: { part: 1, kind: 'dish' }, curry_dish: { part: 2, kind: 'dish' }, subzi_dish: { part: 3, kind: 'dish' }, extra_dish: { part: 4, kind: 'dish' },
  base_category: { part: 1, kind: 'category' }, extra_category: { part: 4, kind: 'category' }, curry_category: { part: 2, kind: 'category' },
} as const;
const linkRule = (owner: { id: number; name: string }, link: Parameters<typeof buildLink>[1]) => buildLink(owner, link, TEST_RULE_PARTS.list);

const dish = (id: number, name: string, type: keyof typeof TEST_PART): ComponentRecord => ({ id, name, part_id: TEST_PART[type], tags: {}, created_at: '' });

const pulao = dish(1, 'Pulao', 'base');
const input = (rules: RuleRecord[] = []): PlanningInput => withParts({ library: [pulao], categories: [], rules });
// The converted parts' ids: Base 1, Curry 2, Subzi 3, Extras 4.
const BASE = 1, CURRY = 2;
/** A plan by part, written as each meal's base, curry, subzi and extras. */
const planOf = (...slots: Partial<LegacyPlanSlot>[]): WeeklyPlan => ({
  slots: slots.map((s) => upgradeSlot({ day: 'monday', meal_slot: 'lunch', base_id: 1, extra_ids: [], ...s }, legacyPartIds(TEST_PART_RECORDS))),
});

describe('explainPlan', () => {
  it('reports a stored plan breaking a current rule, located by day and rule', () => {
    const owned = dayRule(pulao, ['tuesday']);
    const rule: RuleRecord = { id: 7, name: owned.name, spec: owned.spec, enabled: true, created_at: '' };
    const problems = explainPlan(input([rule]), planOf({ day: 'monday', meal_slot: 'lunch' }));
    expect(problems).toContainEqual(expect.objectContaining({ level: 'hard', day: 'monday', ruleId: 7 }));
  });

  it('finds nothing wrong with a plan that breaks no rule', () => {
    const rule: RuleRecord = { id: 7, name: 'x', spec: dayRule(pulao, ['monday']).spec, enabled: true, created_at: '' };
    expect(explainPlan(input([rule]), planOf({})).filter((p) => p.ruleId === 7)).toEqual([]);
  });

  it('does not throw when the plan references a deleted dish', () => {
    const plan = planOf({ base_id: 99, curry_id: 98, extra_ids: [97] });
    expect(() => explainPlan(input(), plan)).not.toThrow();
    expect(missingDishIds(input(), plan)).toEqual([97, 98, 99]);
  });
});

describe('diffPlans', () => {
  const names = new Map([[1, 'Pulao'], [2, 'Paneer'], [3, 'Dal']]);

  it('is empty for equal plans', () => {
    const p = planOf({ curry_id: 2 });
    expect(diffPlans(p, structuredClone(p), names)).toEqual([]);
  });

  it('lists changed slots with dish names and flags those touching the predicate', () => {
    const before = planOf({ curry_id: 2 }, { day: 'tuesday', curry_id: 3 });
    const after = planOf({ curry_id: 3 }, { day: 'tuesday', curry_id: 3 });
    const changes = diffPlans(before, after, names, (id) => id === 2);
    expect(changes).toEqual([{ day: 'monday', meal: 'lunch', before: 'Pulao + Paneer', after: 'Pulao + Dal', touchedByRule: true }]);
    expect(diffPlans(before, after, names)[0].touchedByRule).toBe(false);
  });
});

describe('pairings', () => {
  const pongal = dish(10, 'Pongal', 'base');
  const sambar = dish(11, 'Sambar', 'curry');
  const rasam = dish(12, 'Rasam', 'curry');
  const owned = linkRule(sambar, { mode: 'serve', target: LINK_TARGET.base_dish, values: [10], strength: 'always' });
  const rule: RuleRecord = { id: 5, name: owned.name, spec: owned.spec, enabled: true, created_at: '', owner_component_id: 11 } as RuleRecord;
  const data: PlanningInput = withParts({ library: [pongal, sambar, rasam], categories: [], rules: [rule] });

  it('does not count the paired side against a base that brings it', () => {
    const plan = planOf({ day: 'monday', meal_slot: 'breakfast', base_id: 10 });
    expect(slotConflicts(data, plan, 'monday', 'breakfast', BASE, [10]).get(10)).toBeUndefined();
  });

  it('does not count against a base the dish served with the curry it brings', () => {
    const papad = dish(14, 'Papad', 'extra');
    const comes = linkRule(pongal, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [11], strength: 'always' });
    const served = linkRule(papad, { mode: 'serve', target: LINK_TARGET.curry_dish, values: [11], strength: 'always' });
    const rules: RuleRecord[] = [
      { id: 1, name: comes.name, spec: comes.spec, enabled: true, created_at: '', owner_component_id: 10 } as RuleRecord,
      { id: 2, name: served.name, spec: served.spec, enabled: true, created_at: '', owner_component_id: 14 } as RuleRecord,
    ];
    const chained = withParts({ library: [pongal, sambar, rasam, papad], categories: [], rules });
    const plan = planOf({ day: 'monday', meal_slot: 'breakfast', base_id: 10 });
    expect(slotConflicts(chained, plan, 'monday', 'breakfast', BASE, [10]).get(10)).toBeUndefined();
    // Without the bring through Sambar, Papad's pair would be broken.
    expect(explainPlan(chained, planOf({ day: 'monday', meal_slot: 'breakfast', base_id: 10, curry_id: 11 })).some((p) => p.level === 'hard' && p.ruleId === 2)).toBe(true);
  });

  describe('the meal picker replacing a base that brought its sides', () => {
    const idli = dish(13, 'Idli', 'base');
    const never = exclusionRule(sambar);
    const neverAuto: RuleRecord = { id: 6, name: never.name, spec: never.spec, enabled: true, created_at: '', owner_component_id: 11 } as RuleRecord;
    const idliNeverWith = (curry: number, id: number): RuleRecord =>
      ({ id, name: `Idli never with ${curry}`, spec: { template: 'avoid_with', params: { match: is('id', 13), with: is('id', curry), strength: 'must' } }, enabled: true, created_at: '' });
    const picker = (rules: RuleRecord[], curry: number) => slotConflicts(
      withParts({ library: [pongal, sambar, rasam, idli], categories: [], rules: [rule, neverAuto, ...rules] }),
      planOf({ day: 'monday', meal_slot: 'breakfast', base_id: 10, curry_id: curry }),
      'monday', 'breakfast', BASE, [13],
    );

    it("judges a candidate base without the sides the replaced base brought (Sambar's own rules are not its problem)", () => {
      expect(picker([], 11).get(13)).toBeUndefined();
      expect(picker([idliNeverWith(11, 7)], 11).get(13)).toBeUndefined();
    });

    it('keeps a side the replaced base did not bring', () => {
      expect(picker([idliNeverWith(12, 7)], 12).get(13)?.map((p) => p.ruleId)).toEqual([7]);
    });
  });

  describe('a stored conflict (a second Always curry for Pongal)', () => {
    const rasamLink = linkRule(rasam, { mode: 'serve', target: LINK_TARGET.base_dish, values: [10], strength: 'always' });
    const rasamRule: RuleRecord = { id: 8, name: rasamLink.name, spec: rasamLink.spec, enabled: true, created_at: '', owner_component_id: 12 } as RuleRecord;
    const conflicted: PlanningInput = withParts({ library: [pongal, sambar, rasam], categories: [], rules: [rule, rasamRule, ...capRecords()] });
    const reason = 'Rasam is not served with Pongal: a meal holds one curry and Sambar is always served with it.';

    it('is reported once, as one soft problem worded as the conflict, not per meal', () => {
      const out = planFromData(conflicted, { seed: 3 });
      expect(out.plan.slots.filter((s) => s.parts[BASE][0] === 10).length).toBeGreaterThan(1);
      const rasamProblems = out.problems.filter((p) => p.ruleId === 8);
      expect(rasamProblems).toHaveLength(1);
      expect(rasamProblems[0]).toMatchObject({ level: 'soft', reason, message: reason });
      expect(rasamProblems[0].day).toBeUndefined();
      expect(rasamProblems[0].meal).toBeUndefined();
      // It belongs to the Pongal meals only.
      const pongalMeals = out.plan.slots.filter((s) => s.parts[BASE][0] === 10).map((s) => ({ day: s.day, meal: s.meal_slot }));
      expect(rasamProblems[0].slots).toEqual(expect.arrayContaining(pongalMeals));
      expect(rasamProblems[0].slots).toHaveLength(pongalMeals.length);
    });

    it('names the dish the holding curry is served with when that is not the dish that asked', () => {
      const chutney = dish(14, 'Chutney', 'extra');
      const withChutney: RuleRecord = {
        id: 9, name: 'Chutney with Rasam', enabled: true, created_at: '',
        spec: { template: 'require_with', params: { when: is('id', 14), components: [12], strength: 'must' } },
      } as RuleRecord;
      const plan = planOf({ day: 'monday', meal_slot: 'breakfast', base_id: 10, curry_id: 11, extra_ids: [14] });
      const problems = explainPlan(withParts({ library: [pongal, sambar, rasam, chutney], categories: [], rules: [rule, withChutney, ...capRecords()] }), plan);
      expect(problems.filter((p) => p.ruleId === 9).map((p) => p.reason)).toEqual([
        'Rasam is not served with Chutney: a meal holds one curry and Sambar is always served with Pongal.',
      ]);
    });

    it('explainPlan reports it once as well', () => {
      const plan = planOf(
        { day: 'monday', meal_slot: 'breakfast', base_id: 10, curry_id: 11 },
        { day: 'tuesday', meal_slot: 'breakfast', base_id: 10, curry_id: 11 },
      );
      expect(explainPlan(conflicted, plan).filter((p) => p.ruleId === 8)).toEqual([
        { level: 'soft', reason, message: reason, ruleId: 8, slots: [{ day: 'monday', meal: 'breakfast' }, { day: 'tuesday', meal: 'breakfast' }] },
      ]);
    });
  });

  it('lists the paired sides present in each meal that holds the base', () => {
    const out = planFromData(data, { seed: 3 });
    const withPongal = out.plan.slots.filter((s) => s.parts[BASE][0] === 10);
    expect(withPongal.length).toBeGreaterThan(0);
    for (const s of withPongal) {
      expect(out.paired).toContainEqual({ day: s.day, meal: s.meal_slot, component: 11, by: 10, ruleId: 5 });
    }
    expect(out.paired.every((p) => p.component === 11 && p.by === 10)).toBe(true);
  });

  it('says a pair problem was replaced by the user\'s pick when that role was pinned', () => {
    const out = planFromData(data, {
      seed: 3,
      pins: { 'monday-breakfast': { [BASE]: [10], [CURRY]: [12] } },
    });
    const p = out.problems.find((x) => x.level === 'hard' && x.day === 'monday' && x.meal === 'breakfast' && x.ruleId === 5);
    expect(p).toBeDefined();
    expect(p!.message.endsWith('— replaced by your pick')).toBe(true);
  });

  describe('a comes-with link naming two stews', () => {
    const idiyappam = dish(20, 'Idiyappam', 'base');
    const stewVeg = dish(21, 'Kerala Stew (Veg)', 'curry');
    const stewNonVeg = dish(22, 'Kerala Stew (Non-Veg)', 'curry');
    const record = (id: number, owned: ReturnType<typeof linkRule>): RuleRecord =>
      ({ id, name: owned.name, spec: owned.spec, enabled: true, created_at: '', owner_component_id: owned.owner_component_id } as RuleRecord);

    it('a comes-with link replaced by a pin says so', () => {
      const comes = record(5, linkRule(idiyappam, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [21], strength: 'always' }));
      const out = planFromData(withParts({ library: [idiyappam, sambar, stewVeg, stewNonVeg], categories: [], rules: [comes] }), {
        seed: 3,
        pins: { 'monday-breakfast': { [BASE]: [20], [CURRY]: [11] } },
      });
      const p = out.problems.find((x) => x.level === 'hard' && x.day === 'monday' && x.meal === 'breakfast' && x.ruleId === 5);
      expect(p).toBeDefined();
      expect(p!.message.endsWith('— replaced by your pick')).toBe(true);
    });

    it('the meal picker brings the stew the rules allow', () => {
      const comes = record(5, linkRule(idiyappam, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [21, 22], strength: 'always' }));
      const notVeg: RuleRecord = {
        id: 6, name: 'Idiyappam never with Kerala Stew (Veg)', enabled: true, created_at: '',
        spec: { template: 'avoid_with', params: { match: is('id', 20), with: is('id', 21), strength: 'must' } },
      } as RuleRecord;
      const picker = slotConflicts(
        withParts({ library: [pongal, idiyappam, stewVeg, stewNonVeg], categories: [], rules: [comes, notVeg] }),
        planOf({ day: 'monday', meal_slot: 'breakfast', base_id: 10 }),
        'monday', 'breakfast', BASE, [20],
      );
      expect(picker.get(20)).toBeUndefined();
    });

    it('the meal picker brings a stew with what that stew always comes with', () => {
      const papad = dish(23, 'Papad', 'extra');
      const comes = record(5, linkRule(idiyappam, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [21, 22], strength: 'always' }));
      const vegBrings = record(6, linkRule(stewVeg, { mode: 'comes', target: LINK_TARGET.extra_dish, values: [23], strength: 'always' }));
      const notNonVeg: RuleRecord = {
        id: 7, name: 'Idiyappam never with Kerala Stew (Non-Veg)', enabled: true, created_at: '',
        spec: { template: 'avoid_with', params: { match: is('id', 20), with: is('id', 22), strength: 'must' } },
      } as RuleRecord;
      const picker = slotConflicts(
        withParts({ library: [pongal, idiyappam, stewVeg, stewNonVeg, papad], categories: [], rules: [comes, vegBrings, notNonVeg] }),
        planOf({ day: 'monday', meal_slot: 'breakfast', base_id: 10 }),
        'monday', 'breakfast', BASE, [20],
      );
      expect(picker.get(20)).toBeUndefined();
    });

    it('the meal picker brings the frequent stew when both have been planned equally often', () => {
      // Idiyappam may hold neither stew, so both cost the same and the picker reports the one it brings.
      const comes = record(5, linkRule(idiyappam, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [21, 22], strength: 'always' }));
      const never = (id: number, stew: number): RuleRecord => ({
        id, name: `Idiyappam never with ${stew}`, enabled: true, created_at: '',
        spec: { template: 'avoid_with', params: { match: is('id', 20), with: is('id', stew), strength: 'must' } },
      } as RuleRecord);
      const frequency = defaultRules(TEST_PART_RECORDS)
        .filter((r) => r.default_key === 'prefer-frequent' || r.default_key === 'avoid-rare')
        .map((r, k) => ({ ...r, id: 10 + k, enabled: true, created_at: '' } as RuleRecord));
      const picker = slotConflicts(
        withParts({ library: [pongal, idiyappam, stewVeg, { ...stewNonVeg, frequency: 'frequent' }], categories: [], rules: [comes, never(6, 21), never(7, 22), ...frequency] }),
        planOf(
          { day: 'monday', meal_slot: 'breakfast', base_id: 10 },
          { day: 'thursday', meal_slot: 'lunch', base_id: 10, curry_id: 21 },
          { day: 'saturday', meal_slot: 'lunch', base_id: 10, curry_id: 22 },
        ),
        'monday', 'breakfast', BASE, [20],
      );
      expect(picker.get(20)?.map((p) => p.ruleId)).toEqual([7]);
    });

    it('a pairing it cannot hold names every stew', () => {
      const sambarWith = record(5, linkRule(sambar, { mode: 'serve', target: LINK_TARGET.base_dish, values: [20], strength: 'always' }));
      const comes = record(8, linkRule(idiyappam, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [21, 22], strength: 'always' }));
      const plan = planOf({ day: 'monday', meal_slot: 'breakfast', base_id: 20, curry_id: 11 });
      const problems = explainPlan(withParts({ library: [idiyappam, sambar, stewVeg, stewNonVeg], categories: [], rules: [sambarWith, comes, ...capRecords()] }), plan);
      expect(problems.filter((p) => p.ruleId === 8).map((p) => p.reason)).toEqual([
        'Kerala Stew (Veg) or Kerala Stew (Non-Veg) is not served with Idiyappam: a meal holds one curry and Sambar is always served with it.',
      ]);
    });
  });
});

describe('the meal picker and a link waiting for a curry', () => {
  const pongal = dish(10, 'Pongal', 'base');
  const rice = dish(30, 'Rice', 'base');
  const sambar = dish(11, 'Sambar', 'curry');
  const papad = dish(31, 'Papad', 'extra');
  const owned = linkRule(rice, { mode: 'comes', target: LINK_TARGET.extra_dish, values: [31], when: { 2: [11] } });
  const papadLink: RuleRecord = { id: 5, name: owned.name, spec: owned.spec, enabled: true, created_at: '', owner_component_id: 30 } as RuleRecord;
  const noPapadAtDinner: RuleRecord = {
    id: 6, name: 'Never include Papad at dinner', enabled: true, created_at: '',
    spec: { template: 'exclude', params: { match: is('id', 31), scope: { meals: ['dinner'] }, strength: 'must' } },
  } as RuleRecord;
  const picker = (link: RuleRecord) => slotConflicts(
    withParts({ library: [pongal, rice, sambar, papad], categories: [], rules: [link, noPapadAtDinner] }),
    planOf({ day: 'monday', meal_slot: 'dinner', base_id: 10, curry_id: 11 }),
    'monday', 'dinner', BASE, [30],
  );

  it('leaves out a side the link would bring where it breaks a hard rule, so the base is not marked', () => {
    expect(picker(papadLink).get(30)).toBeUndefined();
  });

  it('a plain link still brings its side and marks the base', () => {
    const plain = linkRule(rice, { mode: 'comes', target: LINK_TARGET.extra_dish, values: [31] });
    const plainLink = { ...papadLink, name: plain.name, spec: plain.spec } as RuleRecord;
    expect(picker(plainLink).get(30)?.map((p) => p.ruleId)).toEqual([6]);
  });
});

describe('stoppedEarly', () => {
  it('is true when the safety cap cut the search short', () => {
    expect(planFromData(input(), { seed: 1, timeLimitMs: 0 }).stoppedEarly).toBe(true);
  });

  it('is false for a search that finished on its own', () => {
    expect(planFromData(input(), { seed: 1 }).stoppedEarly).toBe(false);
  });
});

describe('planFromData without the curry cap rule', () => {
  // Plans are stored by part, so the user's rules alone decide: with "At most one Curry per meal" gone,
  // two Always curries on one base both come.
  it('plans two Always curry links on one base with both curries in every meal', () => {
    const rice = dish(1, 'Rice', 'base');
    const library = [rice, dish(2, 'Sambar', 'curry'), dish(3, 'Rasam', 'curry'), dish(4, 'Roti', 'base')];
    const rules = [...defaultRules(TEST_PART_RECORDS), linkRule(rice, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [2] }), linkRule(rice, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [3] })]
      .map((r, i) => ({ ...r, id: i + 1, enabled: true, created_at: '' }));
    for (const seed of [1, 2, 3]) {
      const outcome = planFromData(withParts({ library, categories: [], rules }), { seed, timeLimitMs: Infinity });
      const riceMeals = outcome.plan.slots.filter((s) => s.parts[BASE][0] === 1);
      expect(riceMeals.length).toBeGreaterThan(0);
      for (const s of riceMeals) expect([...s.parts[CURRY]].sort()).toEqual([2, 3]);
    }
  });
});

describe('planFromData over a part beyond the converted four', () => {
  const DESSERT = 5;
  const parts: PartRecord[] = [...TEST_PART_RECORDS, { id: DESSERT, name: 'Dessert', position: 4, varied: false, created_at: '' }];
  const payasam: ComponentRecord = { ...dish(40, 'Payasam', 'extra'), part_id: DESSERT };
  const library = [dish(1, 'Rice', 'base'), dish(2, 'Sambar', 'curry'), dish(3, 'Beans Poriyal', 'subzi'), payasam];
  const dinnerDessert: RuleRecord = {
    id: 1, name: 'Dinner has a Dessert', enabled: true, created_at: '',
    spec: { template: 'require', params: { match: is('part', DESSERT), scope: { meals: ['dinner'] }, strength: 'must' } },
  } as RuleRecord;

  it('returns meals whose Dessert part holds a dish where an Always rule asks for one', () => {
    const out = planFromData({ ...withParts({ library, categories: [], rules: [dinnerDessert, ...capRecords()] }), parts }, { seed: 1 });
    const dinners = out.plan.slots.filter((s) => s.meal_slot === 'dinner');
    expect(dinners).toHaveLength(7);
    for (const s of dinners) expect(s.parts[DESSERT]).toEqual([40]);
    expect(out.problems.filter((p) => p.level === 'hard')).toEqual([]);
  });

  it('reads every part of a meal for deleted dishes and for changes', () => {
    const withDessert = (id: number): WeeklyPlan => ({ slots: [{ day: 'monday', meal_slot: 'dinner', parts: { ...planOf({}).slots[0].parts, [DESSERT]: [id] } }] });
    expect(missingDishIds(withParts({ library: [pulao], categories: [], rules: [] }), withDessert(96))).toEqual([96]);
    expect(diffPlans(withDessert(40), withDessert(41), new Map([[1, 'Pulao'], [40, 'Payasam'], [41, 'Kheer']])))
      .toEqual([{ day: 'monday', meal: 'dinner', before: 'Pulao + Payasam', after: 'Pulao + Kheer', touchedByRule: false }]);
  });

  it('names a changed meal\'s dishes in part order, by place in the parts list', () => {
    const meal = (dessert: number): WeeklyPlan => ({ slots: [{ day: 'monday', meal_slot: 'dinner', parts: { 1: [1], [DESSERT]: [dessert] } }] });
    // Dessert placed before Base.
    const order = [{ id: DESSERT }, { id: 1 }];
    expect(diffPlans(meal(40), meal(41), new Map([[1, 'Pulao'], [40, 'Payasam'], [41, 'Kheer']]), undefined, order))
      .toEqual([{ day: 'monday', meal: 'dinner', before: 'Payasam + Pulao', after: 'Kheer + Pulao', touchedByRule: false }]);
  });
});

describe('a library with no parts', () => {
  // Every part can be deleted; nothing that reads a plan may throw then (the board and the assistant call these).
  const none: PlanningInput = { library: [pulao], categories: [], rules: [], parts: [] };
  const plan = planOf({ day: 'monday', meal_slot: 'lunch' });

  it('plans an empty week that says why, and reads a stored plan without failing', () => {
    const outcome = planFromData(none, { seed: 1 });
    expect(outcome.plan.slots).toHaveLength(21);
    expect(outcome.problems.map((p) => p.message)).toEqual([NO_PARTS_MESSAGE]);
    expect(explainPlan(none, plan)).toEqual([]);
    expect(pairedSides(none, plan)).toEqual([]);
    expect(broughtByBase(none, 1, 'monday', 'lunch')).toEqual([]);
    expect(slotConflicts(none, plan, 'monday', 'lunch', 1, [1])).toEqual(new Map());
    expect(missingDishIds(none, plan)).toEqual([]);
  });
});

describe('a plan with skipped meals', () => {
  const breakfasts = (id = 5): RuleRecord => ({ id, name: 'No breakfast', enabled: true, created_at: '', spec: { template: 'skip_meal', params: { scope: { meals: ['breakfast'] } } } });
  const everyMeal: RuleRecord = { id: 6, name: 'Pulao always', enabled: true, created_at: '', spec: { template: 'require', params: { match: is('id', 1) } } };
  const at = (plan: WeeklyPlan, day: string, meal: string) => plan.slots.find((s) => s.day === day && s.meal_slot === meal)!;

  it('is checked as it stands: a skipped meal breaks nothing, whatever the rules say now', () => {
    const { plan, problems } = planFromData(input([breakfasts(), everyMeal]), { seed: 1 });
    expect(problems.filter((p) => p.level === 'hard')).toEqual([]);
    // The skip rule deleted since.
    expect(explainPlan(input([everyMeal]), plan).filter((p) => p.level === 'hard')).toEqual([]);
    expect(at(plan, 'monday', 'breakfast')).toMatchObject({ skipped: true, skippedBy: 5 });
  });

  it('a skip rule newer than the plan names the meals it covers, and does not count them as broken', () => {
    const { plan } = planFromData(input(), { seed: 1, meals: { 'monday-breakfast': 'skip' } });
    expect(explainPlan(input([breakfasts()]), plan).filter((p) => p.level === 'hard')).toEqual([]);
    const against = mealsPlannedAgainst(input([breakfasts()]), plan, 5);
    expect(against.map((m) => m.day)).toEqual(['tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']);
    expect(against.every((m) => m.meal === 'breakfast' && !m.byHand)).toBe(true);
  });

  it('the picker offers dishes in a meal planned against the rule without calling the rule broken', () => {
    const { plan } = planFromData(input([breakfasts()]), { seed: 1, meals: { 'monday-breakfast': 'plan' } });
    expect(slotConflicts(input([breakfasts()]), plan, 'monday', 'breakfast', BASE, [1]).size).toBe(0);
  });

  it('diffPlans says a meal is skipped and puts it down to the rule', () => {
    const before = planFromData(input(), { seed: 1 }).plan;
    const after = planFromData(input([breakfasts()]), { seed: 1 }).plan;
    const changes = diffPlans(before, after, new Map([[1, 'Pulao']]));
    expect(changes).toHaveLength(7);
    expect(changes[0]).toEqual({ day: 'monday', meal: 'breakfast', before: 'Pulao', after: 'skipped', touchedByRule: true });
  });
});
