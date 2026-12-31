import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { db, type RuleRecord } from '@/db/client';
import { ensurePartsAndTagGroups } from '@/db/parts-store';
import { capRules, linkRule as buildLink } from '@/rules';
import { legacyPartIds as legacyPartIds, type LegacyParts } from '@/db/parts';
import { usePlanStore } from './plan-store';
import { getWeekPlan, saveWeekPlan } from '@/services/plan-db';
import { upgradeSlot, type LegacyPlanSlot, type LegacyWeeklyPlan } from '@/db/plan-upgrade';
import { getISOWeekStart, addWeeks } from '@/services/week-utils';
import type { MealKey, PlanSlot, WeeklyPlan } from '@/types/plan';
import { buildShoppingList } from '@/services/shopping-list';
import { restoreSnapshot, takeSnapshot } from '@/services/snapshot';
import * as planningService from '@/services/planning';
import { getParts } from '@/services/parts-db';
import { movePart } from '@/services/parts-edit';

// The converted parts by place, 1 to 4 (Base, Curry, Subzi, Extras), as link targets.
const LINK_TARGET = {
  base_dish: { part: 1, kind: 'dish' }, curry_dish: { part: 2, kind: 'dish' }, subzi_dish: { part: 3, kind: 'dish' }, extra_dish: { part: 4, kind: 'dish' },
  base_category: { part: 1, kind: 'category' }, extra_category: { part: 4, kind: 'category' }, curry_category: { part: 2, kind: 'category' },
} as const;
/** A dish's link over the stored parts: a target's part (1 to 4) is the place of the converted part it names. */
const linkRule = async (owner: { id: number; name: string }, link: Parameters<typeof buildLink>[1]) => {
  const parts = await getParts();
  return buildLink(owner, { ...link, target: { ...link.target, part: parts[link.target.part - 1].id } }, parts);
};

// ─── Helpers: weeks written as legacy meals, held by part ─────────────────────

/** The converted parts as stored (read in beforeEach). */
let P: LegacyParts;
/** A legacy week by the stored parts, as the store holds it. */
const toPartPlan = (plan: LegacyWeeklyPlan, parts: LegacyParts): WeeklyPlan => ({ slots: plan.slots.map((s) => upgradeSlot(s, parts)) });
const byPart = async (plan: LegacyWeeklyPlan): Promise<WeeklyPlan> => toPartPlan(plan, legacyPartIds(await db.parts.toArray()));
/** A meal by part, read back as a legacy meal to compare: one dish in Base, Curry and Subzi, the extras listed. */
function legacy(s: PlanSlot): LegacyPlanSlot {
  const one = (part: number) => {
    const ids = s.parts[part] ?? [];
    if (ids.length > 1) throw new Error(`part ${part} holds ${ids.length} dishes`);
    return ids[0];
  };
  const curry = one(P.curry);
  const subzi = one(P.subzi);
  return {
    day: s.day, meal_slot: s.meal_slot, base_id: one(P.base)!,
    ...(curry !== undefined && { curry_id: curry }), ...(subzi !== undefined && { subzi_id: subzi }), extra_ids: [...(s.parts[P.extra] ?? [])],
  };
}

function legacyPlan(): LegacyWeeklyPlan {
  const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
  const slots = ['breakfast', 'lunch', 'dinner'] as const;
  return {
    slots: days.flatMap(day =>
      slots.map(meal_slot => ({
        day,
        meal_slot,
        base_id: 1,
        extra_ids: [],
      })),
    ),
  };
}

/** Rice, dish 1, as a stored base, so a lock on it can be kept. */
const storeRice = () => db.components.put({ id: 1, name: 'Rice', part_id: P.base, tags: {}, created_at: '' });

/** Every meal Rice (dish 1) alone, by part. */
const makePlan = (): WeeklyPlan => toPartPlan(legacyPlan(), P);

// ─── beforeEach: reset store + clear DB ───────────────────────────────────────

beforeEach(async () => {
  await db.transaction('rw', db.parts, db.tag_groups, db.components, db.app_state, () => ensurePartsAndTagGroups()); // the app creates them at start
  await db.saved_plans.clear();
  P = legacyPartIds(await db.parts.toArray());
  // Reset store to initial state
  usePlanStore.setState({
    plan: null,
    locks: {},
    problems: [],
    ruleIssues: [],
    paired: [],
    stoppedEarly: false,
    droppedLocks: 0,
    isGenerating: false,
    hydrated: false,
    problemsDismissed: false,
    currentWeekStart: getISOWeekStart(new Date()),
    isReadOnly: false,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ─── Store tests ──────────────────────────────────────────────────────────────

describe('plan-store', () => {
  /** Monday lunch holds Rice, Dal and two extras (Papad 5, Pickle 6). */
  const withExtras = (): WeeklyPlan => {
    const plan = makePlan();
    plan.slots[1] = { ...plan.slots[1], parts: { [P.base]: [1], [P.curry]: [2], [P.subzi]: [], [P.extra]: [5, 6] } };
    return plan;
  };

  it('setLock locks one dish of a meal and stores the lock by dish', async () => {
    usePlanStore.setState({ plan: withExtras() });

    usePlanStore.getState().setLock('monday-lunch', 6, true);

    expect(usePlanStore.getState().locks).toEqual({ 'monday-lunch': [6] });
    await vi.waitFor(async () => expect((await getWeekPlan(getISOWeekStart(new Date())))?.locks).toEqual({ 'monday-lunch': [6] }));
  });

  it('setLock unlocks one dish and keeps the others of the meal locked', () => {
    usePlanStore.setState({ plan: withExtras(), locks: { 'monday-lunch': [5, 6], 'monday-dinner': [1] } });
    usePlanStore.getState().setLock('monday-lunch', 5, false);
    expect(usePlanStore.getState().locks).toEqual({ 'monday-lunch': [6], 'monday-dinner': [1] });
    usePlanStore.getState().setLock('monday-lunch', 6, false);
    expect(usePlanStore.getState().locks).toEqual({ 'monday-dinner': [1] });
  });

  it('lockDay locks every dish of the day and unlockDay unlocks them', () => {
    usePlanStore.setState({ plan: withExtras(), locks: { 'tuesday-lunch': [1] } });

    usePlanStore.getState().lockDay('monday');
    expect(usePlanStore.getState().locks).toEqual({
      'monday-breakfast': [1], 'monday-lunch': [1, 2, 5, 6], 'monday-dinner': [1], 'tuesday-lunch': [1],
    });

    usePlanStore.getState().unlockDay('monday');
    expect(usePlanStore.getState().locks).toEqual({ 'tuesday-lunch': [1] });
  });

  it('on Monday opens the plan made for the new week, not last week\'s', async () => {
    const mark = (id: number): WeeklyPlan => ({ slots: makePlan().slots.map(s => ({ ...s, parts: { [P.base]: [id] } })) });
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 0, 7) });
    try {
      await saveWeekPlan('2026-01-05', mark(1), {});
      await saveWeekPlan('2026-01-12', mark(2), {});
      vi.setSystemTime(new Date(2026, 0, 12));
      await usePlanStore.getState().initFromDB();
      expect(usePlanStore.getState().plan).toEqual(mark(2));
      vi.setSystemTime(new Date(2026, 0, 19));
      await usePlanStore.getState().navigateToWeek('2026-01-19');
      expect(usePlanStore.getState().plan).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('initFromDB loads plan and locks saved for this week', async () => {
    const plan = makePlan();
    const locks = { 'monday-breakfast': [1] };
    await storeRice();
    await saveWeekPlan(getISOWeekStart(new Date()), plan, locks);

    await usePlanStore.getState().initFromDB();

    const state = usePlanStore.getState();
    expect(state.plan).toEqual(plan);
    expect(state.locks).toEqual(locks);
    expect(state.hydrated).toBe(true);
    expect(state.droppedLocks).toBe(0);
  });

  it('initFromDB sets hydrated to true even when no plan exists in DB', async () => {
    // DB is empty (cleared in beforeEach)
    await usePlanStore.getState().initFromDB();

    const state = usePlanStore.getState();
    expect(state.hydrated).toBe(true);
    expect(state.plan).toBeNull();
    expect(state.locks).toEqual({});
  });

  describe('locks that can no longer be kept', () => {
    // Rice (1) and Idli (3) are both bases; the stored lock holds both in Monday breakfast, and dish 99 is gone.
    async function storeTwoBaseLocks() {
      await db.components.clear();
      const dish = (id: number, name: string, componentType: 'base' | 'curry') => ({ id, name, part_id: P[componentType], tags: {}, created_at: '' });
      await db.components.bulkAdd([dish(1, 'Rice', 'base'), dish(3, 'Idli', 'base')]);
      return { 'monday-breakfast': [1, 3], 'monday-lunch': [99] };
    }

    it('are counted once on load and let go, without saving', async () => {
      const locks = await storeTwoBaseLocks();
      await saveWeekPlan(getISOWeekStart(new Date()), makePlan(), locks);

      await usePlanStore.getState().initFromDB();

      expect(usePlanStore.getState().droppedLocks).toBe(2);
      expect(usePlanStore.getState().locks).toEqual({ 'monday-breakfast': [1] });
      expect((await getWeekPlan(getISOWeekStart(new Date())))?.locks).toEqual(locks);

      usePlanStore.getState().dismissDroppedLocks();
      expect(usePlanStore.getState().droppedLocks).toBe(0);
      // A Regenerate after that does not count them again.
      vi.spyOn(planningService, 'generatePlan').mockResolvedValue({ plan: makePlan(), problems: [], ruleIssues: [], paired: [], stoppedEarly: false });
      await usePlanStore.getState().regenerate();
      expect(usePlanStore.getState().droppedLocks).toBe(0);
    });

    it('once dismissed, are not counted again when the plan is loaded again', async () => {
      await saveWeekPlan(getISOWeekStart(new Date()), makePlan(), await storeTwoBaseLocks());
      await usePlanStore.getState().initFromDB();
      expect(usePlanStore.getState().droppedLocks).toBe(2);

      usePlanStore.getState().dismissDroppedLocks();
      await vi.waitFor(async () => expect((await getWeekPlan(getISOWeekStart(new Date())))?.locks).toEqual({ 'monday-breakfast': [1] }));

      await usePlanStore.getState().initFromDB();
      expect(usePlanStore.getState().droppedLocks).toBe(0);
    });

    it('a lock changed while Regenerate runs is kept', async () => {
      usePlanStore.setState({ plan: makePlan(), locks: { 'monday-breakfast': [1] } });
      await storeRice();
      let finish!: () => void;
      vi.spyOn(planningService, 'generatePlan').mockImplementation(() =>
        new Promise((resolve) => { finish = () => resolve({ plan: makePlan(), problems: [], ruleIssues: [], paired: [], stoppedEarly: false }); }));
      const running = usePlanStore.getState().regenerate();
      await vi.waitFor(() => expect(finish).toBeDefined());
      usePlanStore.getState().setLock('monday-breakfast', 1, false);
      finish();
      await running;
      expect(usePlanStore.getState().locks).toEqual({});
    });

    it('are counted by a Regenerate, which keeps only the locks it pinned', async () => {
      usePlanStore.setState({ plan: makePlan(), locks: await storeTwoBaseLocks() });
      const spy = vi.spyOn(planningService, 'generatePlan').mockResolvedValue({ plan: makePlan(), problems: [], ruleIssues: [], paired: [], stoppedEarly: false });

      await usePlanStore.getState().regenerate();

      expect(spy).toHaveBeenCalledWith({ leftovers: {}, meals: {}, pins: { 'monday-breakfast': { [P.base]: [1] } } });
      expect(usePlanStore.getState().droppedLocks).toBe(2);
      expect(usePlanStore.getState().locks).toEqual({ 'monday-breakfast': [1] });
      usePlanStore.getState().dismissDroppedLocks();
      await usePlanStore.getState().regenerate();
      expect(usePlanStore.getState().droppedLocks).toBe(0);
    });

    it('are not counted on a past week, which cannot be planned again', async () => {
      const pastWeek = addWeeks(getISOWeekStart(new Date()), -1);
      await saveWeekPlan(pastWeek, makePlan(), await storeTwoBaseLocks());
      await usePlanStore.getState().navigateToWeek(pastWeek);
      expect(usePlanStore.getState().droppedLocks).toBe(0);
    });
  });

  describe('swapDish', () => {
    beforeEach(() => {
      vi.spyOn(planningService, 'generatePlan').mockRejectedValue(new Error('no re-plan here'));
    });
    const lunch = () => usePlanStore.getState().plan!.slots[1].parts;

    it('puts the pick in place of the dish it replaces', () => {
      usePlanStore.setState({ plan: withExtras() });
      usePlanStore.getState().swapDish('monday-lunch', P.extra, 7, 5);
      expect(lunch()[P.extra]).toEqual([7, 6]);
    });

    it('adds the pick to the part without `replacing`', () => {
      usePlanStore.setState({ plan: withExtras() });
      usePlanStore.getState().swapDish('monday-lunch', P.extra, 7);
      expect(lunch()[P.extra]).toEqual([5, 6, 7]);
    });

    it('adds a dish to a part the meal does not hold yet', () => {
      usePlanStore.setState({ plan: withExtras() });
      usePlanStore.getState().swapDish('monday-lunch', 42, 40);
      expect(lunch()[42]).toEqual([40]);
    });

    it('lets go of the lock of the dish it replaces', () => {
      usePlanStore.setState({ plan: withExtras(), locks: { 'monday-lunch': [5, 6] } });
      usePlanStore.getState().swapDish('monday-lunch', P.extra, 7, 5);
      expect(usePlanStore.getState().locks).toEqual({ 'monday-lunch': [6] });
    });
  });

  it('re-plans only the meal whose base was picked by hand', async () => {
    await db.components.clear();
    await db.rules.clear();
    // A stored library holds the cap rules that keep a meal to one curry.
    for (const cap of capRules((await db.parts.toArray()).sort((x, y) => x.position - y.position))) await db.rules.add({ ...cap, enabled: true, created_at: '' } as RuleRecord);
    const now = '';
    const add = async (name: string, componentType: 'base' | 'curry' | 'extra') =>
      await db.components.add({ name, part_id: P[componentType], tags: {}, created_at: now }) as number;
    const rice = await add('Rice', 'base');
    const idli = await add('Idli', 'base');
    const dal = await add('Dal', 'curry');
    const sambar = await add('Sambar', 'curry');
    const rasam = await add('Rasam', 'curry');
    const chutney = await add('Chutney', 'extra');
    const podi = await add('Podi', 'extra');
    const store = async (rule: Awaited<ReturnType<typeof linkRule>>) => { await db.rules.add({ ...rule, enabled: true, created_at: now } as RuleRecord); };
    await store(await linkRule({ id: sambar, name: 'Sambar' }, { mode: 'serve', target: LINK_TARGET.base_dish, values: [idli] }));
    await store(await linkRule({ id: podi, name: 'Podi' }, { mode: 'serve', target: LINK_TARGET.base_dish, values: [idli] }));
    await store(await linkRule({ id: chutney, name: 'Chutney' }, { mode: 'serve', target: LINK_TARGET.base_dish, values: [idli], strength: 'usually' }));
    await store(await linkRule({ id: chutney, name: 'Chutney' }, { mode: 'never', target: LINK_TARGET.extra_dish, values: [podi] }));

    const plan = legacyPlan();
    plan.slots = plan.slots.map((s, i) => ({ ...s, base_id: rice, ...(i % 2 ? { curry_id: dal } : {}), extra_ids: i % 3 ? [] : [chutney] }));
    plan.slots[0] = { ...plan.slots[0], curry_id: dal, extra_ids: [] };
    plan.slots[3] = { ...plan.slots[3], curry_id: rasam, extra_ids: [] };
    usePlanStore.setState({ plan: toPartPlan(plan, P), locks: { 'tuesday-breakfast': [rasam] } });
    const before = usePlanStore.getState().plan!.slots;

    usePlanStore.getState().swapDish('monday-breakfast', P.base, idli, rice);
    usePlanStore.getState().swapDish('tuesday-breakfast', P.base, idli, rice);

    const slots = () => usePlanStore.getState().plan!.slots;
    await vi.waitFor(() => {
      expect(legacy(slots()[0])).toEqual({ day: 'monday', meal_slot: 'breakfast', base_id: idli, curry_id: sambar, extra_ids: [podi] });
      expect(legacy(slots()[3])).toEqual({ day: 'tuesday', meal_slot: 'breakfast', base_id: idli, curry_id: rasam, extra_ids: [podi] });
    }, { timeout: 5000 });
    slots().forEach((s, i) => { if (i !== 0 && i !== 3) expect(s).toBe(before[i]); });
  }, 10_000);

  describe('a dish picked by hand brings the dishes it brings', () => {
    // Rice meals with Dal; Sambar is served with Papad; Idli always brings Kootu.
    async function setup() {
      const now = '';
      const add = async (name: string, componentType: 'base' | 'curry' | 'extra') =>
        await db.components.add({ name, part_id: P[componentType], tags: {}, created_at: now }) as number;
      const ids = {
        rice: await add('Rice', 'base'), idli: await add('Idli', 'base'),
        dal: await add('Dal', 'curry'), sambar: await add('Sambar', 'curry'), rasam: await add('Rasam', 'curry'), kootu: await add('Kootu', 'curry'),
        papad: await add('Papad', 'extra'), chutney: await add('Chutney', 'extra'),
      };
      const store = async (rule: Awaited<ReturnType<typeof linkRule>>) => { await db.rules.add({ ...rule, enabled: true, created_at: now } as RuleRecord); };
      await store(await linkRule({ id: ids.papad, name: 'Papad' }, { mode: 'serve', target: LINK_TARGET.curry_dish, values: [ids.sambar] }));
      const plan = legacyPlan();
      plan.slots = plan.slots.map(s => ({ ...s, base_id: ids.rice, curry_id: ids.dal, extra_ids: [ids.chutney] }));
      usePlanStore.setState({ plan: toPartPlan(plan, P), locks: {} });
      return { ids, plan: usePlanStore.getState().plan!, store };
    }
    const meal = () => legacy(usePlanStore.getState().plan!.slots[0]);
    const othersAsBefore = (before: WeeklyPlan) =>
      usePlanStore.getState().plan!.slots.forEach((s, i) => { if (i !== 0) expect(s).toBe(before.slots[i]); });

    it('a curry served with an extra brings it, and the meal keeps its other dishes', async () => {
      const { ids, plan } = await setup();
      usePlanStore.getState().swapDish('monday-breakfast', P.curry, ids.sambar, ids.dal);
      await vi.waitFor(() => expect(new Set(meal().extra_ids)).toEqual(new Set([ids.chutney, ids.papad])), { timeout: 5000 });
      expect(meal()).toMatchObject({ base_id: ids.rice, curry_id: ids.sambar });
      othersAsBefore(plan);
    }, 10_000);

    it('a dish that brings nothing leaves the meal as it was', async () => {
      const { ids, plan } = await setup();
      const spy = vi.spyOn(planningService, 'generatePlan');
      usePlanStore.getState().swapDish('monday-breakfast', P.curry, ids.rasam, ids.dal);
      await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2), { timeout: 5000 });
      await vi.waitFor(() => expect(usePlanStore.getState().isGenerating).toBe(false));
      await spy.mock.results[1].value;
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(meal()).toEqual({ day: 'monday', meal_slot: 'breakfast', base_id: ids.rice, curry_id: ids.rasam, extra_ids: [ids.chutney] });
      othersAsBefore(plan);
    }, 10_000);

    it('keeps a curry picked beside a base that always brings another, and reports the base link', async () => {
      const { ids, plan, store } = await setup();
      await store(await linkRule({ id: ids.kootu, name: 'Kootu' }, { mode: 'serve', target: LINK_TARGET.base_dish, values: [ids.idli] }));
      usePlanStore.setState({ plan: { slots: plan.slots.map((s, i) => (i === 0 ? { ...s, parts: { ...s.parts, [P.base]: [ids.idli], [P.curry]: [ids.kootu] } } : s)) } });
      const before = usePlanStore.getState().plan!;
      usePlanStore.getState().swapDish('monday-breakfast', P.curry, ids.rasam, ids.kootu);
      await vi.waitFor(() => expect(usePlanStore.getState().problems.length).toBeGreaterThan(0), { timeout: 5000 });
      const { problems } = usePlanStore.getState();
      expect(problems.find(p => p.day === 'monday' && p.meal === 'breakfast' && /Idli/.test(p.message) && /Kootu/.test(p.message))).toBeDefined();
      expect(meal()).toMatchObject({ base_id: ids.idli, curry_id: ids.rasam });
      othersAsBefore(before);
    }, 10_000);

    it('a curry added beside the one there re-plans the meal and reports the stored curry cap, without failing', async () => {
      const { ids } = await setup();
      // The stored cap rule is what holds a meal to one curry now.
      await db.rules.filter((r) => r.name.startsWith('At most one')).delete();
      for (const cap of capRules((await db.parts.toArray()).sort((a, b) => a.position - b.position))) await db.rules.add({ ...cap, enabled: true, created_at: '' } as RuleRecord);
      const spy = vi.spyOn(planningService, 'generatePlan');
      usePlanStore.getState().swapDish('monday-breakfast', P.curry, ids.rasam);
      await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2), { timeout: 5000 });
      await expect(spy.mock.results[1].value).resolves.toBeDefined();
      await new Promise(resolve => setTimeout(resolve, 0));
      const lunch = usePlanStore.getState().plan!.slots[0];
      expect(lunch.parts[P.curry]).toEqual([ids.dal, ids.rasam]);
      expect(usePlanStore.getState().problems.filter(p => p.level === 'hard').map(p => p.message))
        .toEqual(['Curries: at most 1 per meal — Monday breakfast']);
    }, 10_000);

    it('after the parts are reordered, a swap leaves the meal with a dish of the new first part', async () => {
      const { ids } = await setup();
      // Subzi moves to the top; no stored meal holds a subzi, so the re-plan must choose one.
      const bhindi = await db.components.add({ name: 'Bhindi', part_id: P.subzi, tags: {}, created_at: '' }) as number;
      const order = (await getParts()).map((p) => p.id);
      await movePart(P.subzi, 0);
      try {
        const spy = vi.spyOn(planningService, 'generatePlan');
        usePlanStore.getState().swapDish('monday-breakfast', P.curry, ids.rasam, ids.dal);
        await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2), { timeout: 5000 });
        await spy.mock.results[1].value;
        await new Promise(resolve => setTimeout(resolve, 0));
        const parts = usePlanStore.getState().plan!.slots[0].parts;
        expect(parts[P.subzi]).toEqual([bhindi]);
        expect(parts[P.curry]).toEqual([ids.rasam]);
      } finally {
        for (const [position, id] of order.entries()) await db.parts.update(id, { position });
      }
    }, 10_000);

    it('keeps a locked part beside the pick', async () => {
      const { ids, plan } = await setup();
      const spy = vi.spyOn(planningService, 'generatePlan');
      usePlanStore.setState({ locks: { 'monday-breakfast': [ids.chutney] } });
      usePlanStore.getState().swapDish('monday-breakfast', P.curry, ids.sambar, ids.dal);
      await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2), { timeout: 5000 });
      await spy.mock.results[1].value;
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(meal().curry_id).toBe(ids.sambar);
      expect(meal().extra_ids).toEqual([ids.chutney]);
      othersAsBefore(plan);
    }, 10_000);
  });

  it('keeps a curry picked by hand while its meal is being re-planned', async () => {
    let finish!: () => void;
    const planned = legacyPlan();
    planned.slots[0] = { ...planned.slots[0], base_id: 2, curry_id: 30 };
    const plannedByPart = await byPart(planned);
    vi.spyOn(planningService, 'generatePlan').mockImplementation(() =>
      new Promise((resolve) => { finish = () => resolve({ plan: plannedByPart, problems: [], ruleIssues: [], paired: [] } as never); }));
    usePlanStore.setState({ plan: makePlan() });

    usePlanStore.getState().swapDish('monday-breakfast', P.base, 2, 1);
    usePlanStore.getState().swapDish('monday-breakfast', P.curry, 40);
    // The re-plan reads the library before it plans.
    await vi.waitFor(() => expect(finish).toBeDefined());
    finish();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(legacy(usePlanStore.getState().plan!.slots[0])).toMatchObject({ base_id: 2, curry_id: 40 });
  });

  it('applies the re-plan of a meal left as it was picked', async () => {
    const planned = legacyPlan();
    planned.slots[0] = { ...planned.slots[0], base_id: 2, curry_id: 30 };
    vi.spyOn(planningService, 'generatePlan').mockResolvedValue({ plan: await byPart(planned), problems: [], ruleIssues: [], paired: [] } as never);
    usePlanStore.setState({ plan: makePlan() });

    usePlanStore.getState().swapDish('monday-breakfast', P.base, 2, 1);

    await vi.waitFor(() => expect(legacy(usePlanStore.getState().plan!.slots[0])).toMatchObject({ base_id: 2, curry_id: 30 }));
  });

  it('keeps the pairings of a generated plan', async () => {
    const paired = [{ day: 'monday', meal: 'breakfast', component: 30, by: 2 }];
    vi.spyOn(planningService, 'generatePlan').mockResolvedValue({ plan: makePlan(), problems: [], ruleIssues: [], paired } as never);
    usePlanStore.setState({ plan: makePlan() });
    await usePlanStore.getState().regenerate();
    expect(usePlanStore.getState().paired).toEqual(paired);
  });

  it('drops the pairings of a meal swapped by hand and keeps the others', () => {
    usePlanStore.setState({
      plan: makePlan(),
      paired: [
        { day: 'monday', meal: 'breakfast', component: 30, by: 2 },
        { day: 'tuesday', meal: 'breakfast', component: 31, by: 2 },
      ],
    });
    usePlanStore.getState().swapDish('monday-breakfast', P.curry, 40);
    expect(usePlanStore.getState().paired).toEqual([{ day: 'tuesday', meal: 'breakfast', component: 31, by: 2 }]);
  });

  it('swapDish persists an explicitly selected incompatible curry unchanged', async () => {
    vi.spyOn(planningService, 'generatePlan').mockRejectedValue(new Error('no re-plan here')); // 999 is no stored dish
    usePlanStore.setState({ plan: makePlan() });

    usePlanStore.getState().swapDish('monday-lunch', P.curry, 999);

    expect(usePlanStore.getState().plan?.slots.find(
      slot => slot.day === 'monday' && slot.meal_slot === 'lunch',
    )?.parts[P.curry]).toEqual([999]);

    await new Promise(resolve => setTimeout(resolve, 50));

    const curry = legacyPartIds(await db.parts.toArray()).curry;
    const record = await getWeekPlan(getISOWeekStart(new Date()));
    expect(record?.slots.slots.find(
      slot => slot.day === 'monday' && slot.meal_slot === 'lunch',
    )?.parts[curry]).toEqual([999]);
  });

  /** Base 1 and the incompatible curry 999 as stored dishes: a lock on a dish that is gone is dropped. */
  const storeLockedDishes = async () => {
    await db.components.clear();
    const dish = (id: number, name: string, componentType: 'base' | 'curry') => ({ id, name, part_id: P[componentType], tags: {}, created_at: '' });
    await db.components.bulkAdd([dish(1, 'Rice', 'base'), dish(999, 'Incompatible curry', 'curry')]);
  };

  it('regenerate pins locked incompatible curry selections unchanged', async () => {
    await storeLockedDishes();
    const plan = legacyPlan();
    plan.slots = plan.slots.map((slot) => (
      slot.day === 'monday' && slot.meal_slot === 'lunch'
        ? { ...slot, curry_id: 999 }
        : slot
    ));

    const generateSpy = vi.spyOn(planningService, 'generatePlan').mockResolvedValue({
      plan: await byPart(plan),
      problems: [],
      ruleIssues: [],
      paired: [],
      stoppedEarly: false,
    });

    usePlanStore.setState({ plan: await byPart(plan), locks: { 'monday-lunch': [1, 999] } });

    await usePlanStore.getState().regenerate();

    const { base, curry } = legacyPartIds(await db.parts.toArray());
    expect(generateSpy).toHaveBeenCalledWith({
      meals: {},
      leftovers: {},
      pins: {
        'monday-lunch': {
          [base]: [1],
          [curry]: [999],
        },
      },
    });
  });

  it('regenerate pins a locked curry even when the base itself is not locked', async () => {
    await storeLockedDishes();
    const plan = legacyPlan();
    plan.slots = plan.slots.map((slot) => (
      slot.day === 'monday' && slot.meal_slot === 'lunch'
        ? { ...slot, curry_id: 999 }
        : slot
    ));

    const generateSpy = vi.spyOn(planningService, 'generatePlan').mockResolvedValue({
      plan: await byPart(plan),
      problems: [],
      ruleIssues: [],
      paired: [],
      stoppedEarly: false,
    });

    usePlanStore.setState({ plan: await byPart(plan), locks: { 'monday-lunch': [999] } });

    await usePlanStore.getState().regenerate();

    const { curry } = legacyPartIds(await db.parts.toArray());
    expect(generateSpy).toHaveBeenCalledWith({
      meals: {},
      leftovers: {},
      pins: {
        'monday-lunch': {
          [curry]: [999],
        },
      },
    });
  });
});

// ─── Week navigation tests ────────────────────────────────────────────────────

describe('week navigation', () => {
  it('navigateToWeek sets currentWeekStart and isReadOnly for past week', async () => {
    const thisWeek = getISOWeekStart(new Date());
    const pastWeek = addWeeks(thisWeek, -2);

    await usePlanStore.getState().navigateToWeek(pastWeek);

    const state = usePlanStore.getState();
    expect(state.currentWeekStart).toBe(pastWeek);
    expect(state.isReadOnly).toBe(true);
  });

  it('navigateToWeek to current week sets isReadOnly false and loads its saved plan', async () => {
    const thisWeek = getISOWeekStart(new Date());
    const pastWeek = addWeeks(thisWeek, -1);
    const plan = makePlan();
    const locks = { 'monday-breakfast': [1] };
    await storeRice();
    await saveWeekPlan(getISOWeekStart(new Date()), plan, locks);

    // Navigate away first
    await usePlanStore.getState().navigateToWeek(pastWeek);
    expect(usePlanStore.getState().isReadOnly).toBe(true);

    // Navigate back to current week
    await usePlanStore.getState().navigateToWeek(thisWeek);

    const state = usePlanStore.getState();
    expect(state.currentWeekStart).toBe(thisWeek);
    expect(state.isReadOnly).toBe(false);
    expect(state.plan).toEqual(plan);
    expect(state.locks).toEqual(locks);
  });

  describe('the pairings of a stored plan', () => {
    // Pongal with Sambar (always served with it) on Monday breakfast; every other meal is Rice alone.
    async function storedPairing() {
      await db.components.clear();
      await db.rules.clear();
      const add = async (name: string, componentType: 'base' | 'curry') =>
        await db.components.add({ name, part_id: P[componentType], tags: {}, created_at: '' }) as number;
      const rice = await add('Rice', 'base');
      const pongal = await add('Pongal', 'base');
      const sambar = await add('Sambar', 'curry');
      await db.rules.add({ ...await linkRule({ id: sambar, name: 'Sambar' }, { mode: 'serve', target: LINK_TARGET.base_dish, values: [pongal] }), enabled: true, created_at: '' } as RuleRecord);
      const plan = legacyPlan();
      plan.slots = plan.slots.map((s) => ({ ...s, base_id: rice }));
      plan.slots[0] = { ...plan.slots[0], base_id: pongal, curry_id: sambar };
      return { plan: toPartPlan(plan, P), expected: [{ day: 'monday', meal: 'breakfast', component: sambar, by: pongal, ruleId: expect.any(Number) }] };
    }

    it('are worked out when the app loads the current plan', async () => {
      const { plan, expected } = await storedPairing();
      await saveWeekPlan(getISOWeekStart(new Date()), plan, {});
      await usePlanStore.getState().initFromDB();
      expect(usePlanStore.getState().paired).toEqual(expected);
    });

    it('are worked out when navigating to the current week', async () => {
      const { plan, expected } = await storedPairing();
      await saveWeekPlan(getISOWeekStart(new Date()), plan, {});
      await usePlanStore.getState().navigateToWeek(getISOWeekStart(new Date()));
      expect(usePlanStore.getState().paired).toEqual(expected);
    });

    it('are worked out when navigating to another saved week', async () => {
      const { plan, expected } = await storedPairing();
      const nextWeek = addWeeks(getISOWeekStart(new Date()), 1);
      await saveWeekPlan(nextWeek, plan, {});
      await usePlanStore.getState().navigateToWeek(nextWeek);
      expect(usePlanStore.getState().paired).toEqual(expected);
    });

    it('are not applied once another plan has been loaded meanwhile', async () => {
      const { plan } = await storedPairing();
      await saveWeekPlan(getISOWeekStart(new Date()), plan, {});
      const input = await planningService.loadPlanningInput();
      let release!: () => void;
      vi.spyOn(planningService, 'loadPlanningInput').mockImplementation(() => new Promise((resolve) => { release = () => resolve(input); }));
      const loading = usePlanStore.getState().navigateToWeek(getISOWeekStart(new Date()));
      await vi.waitFor(() => expect(release).toBeDefined());
      usePlanStore.setState({ plan: makePlan(), paired: [] });
      release();
      await loading;
      expect(usePlanStore.getState().paired).toEqual([]);
    });
  });

  it('shows a past week holding a dish of a part deleted since as stored, without failing', async () => {
    const pastWeek = addWeeks(getISOWeekStart(new Date()), -1);
    const plan = makePlan();
    plan.slots[0] = { ...plan.slots[0], parts: { ...plan.slots[0].parts, 77: [5] } };
    await saveWeekPlan(pastWeek, plan, {});

    await usePlanStore.getState().navigateToWeek(pastWeek);

    expect(usePlanStore.getState().plan).toEqual(plan);
    expect(usePlanStore.getState().paired).toEqual([]);
  });

  it('navigateToWeek to future week with no saved plan sets plan to null', async () => {
    const thisWeek = getISOWeekStart(new Date());
    const futureWeek = addWeeks(thisWeek, 2);

    await usePlanStore.getState().navigateToWeek(futureWeek);

    const state = usePlanStore.getState();
    expect(state.currentWeekStart).toBe(futureWeek);
    expect(state.plan).toBeNull();
    expect(state.isReadOnly).toBe(false);
  });
});

describe('stoppedEarly', () => {
  const outcome = async (stoppedEarly: boolean) => ({ plan: makePlan(), problems: [], ruleIssues: [], paired: [], stoppedEarly }) as never;

  it('is set by Generate and cleared by a following Regenerate', async () => {
    const spy = vi.spyOn(planningService, 'generatePlan').mockResolvedValueOnce(await outcome(true));
    await usePlanStore.getState().generateFresh();
    expect(usePlanStore.getState().stoppedEarly).toBe(true);
    spy.mockResolvedValueOnce(await outcome(false));
    await usePlanStore.getState().regenerate();
    expect(usePlanStore.getState().stoppedEarly).toBe(false);
  });

  it.each([
    ['sets', false, true],
    ['clears', true, false],
  ])('a base picked by hand neither %s the note', async (_w, before, outcomeValue) => {
    const planned = legacyPlan();
    planned.slots[0] = { ...planned.slots[0], base_id: 2, curry_id: 30 };
    vi.spyOn(planningService, 'generatePlan').mockResolvedValue({ plan: await byPart(planned), problems: [], ruleIssues: [], paired: [], stoppedEarly: outcomeValue } as never);
    usePlanStore.setState({ plan: makePlan(), stoppedEarly: before });
    usePlanStore.getState().swapDish('monday-breakfast', P.base, 2, 1);
    await vi.waitFor(() => expect(legacy(usePlanStore.getState().plan!.slots[0])).toMatchObject({ base_id: 2, curry_id: 30 }));
    expect(usePlanStore.getState().stoppedEarly).toBe(before);
  });

  it('is reset by week navigation', async () => {
    usePlanStore.setState({ stoppedEarly: true });
    await usePlanStore.getState().navigateToWeek(addWeeks(getISOWeekStart(new Date()), -1));
    expect(usePlanStore.getState().stoppedEarly).toBe(false);
    usePlanStore.setState({ stoppedEarly: true });
    await usePlanStore.getState().navigateToWeek(getISOWeekStart(new Date()));
    expect(usePlanStore.getState().stoppedEarly).toBe(false);
  });
});

describe('exportPlan', () => {
  it('lists each meal\'s dishes part by part in meal order, then dishes of parts deleted since', async () => {
    // Dessert is placed second, after Base; part 77 was deleted.
    const dessert = await db.parts.add({ name: 'Dessert', position: 0.5, varied: true, created_at: '' } as never) as number;
    const plan = makePlan();
    plan.slots[0] = { ...plan.slots[0], parts: { [P.extra]: [4], 77: [5], [dessert]: [3], [P.curry]: [2], [P.base]: [1] } };
    usePlanStore.setState({ plan });
    const fetchMock = vi.fn<(url: string, init: { body: string }) => Promise<Response>>(async () => new Response(new Blob(['png'])));
    vi.stubGlobal('fetch', fetchMock);
    try {
      // Only what is sent matters here (saving the image needs a browser).
      await usePlanStore.getState().exportPlan({ 1: 'Rice', 2: 'Dal', 3: 'Kheer', 4: 'Papad', 5: 'Old dish' });
    } finally {
      vi.unstubAllGlobals();
    }
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.slots[0].text).toBe('Rice, Kheer, Dal, Papad, Old dish');
    expect(body.slots[1].text).toBe('Rice');
  });

  it.each([
    ['shows the server\'s own words when it refuses', async () => Response.json({ error: 'Too many requests.' }, { status: 429 }), 'Too many requests.'],
    ['says so when the answer is not ours', async () => new Response('<html>', { status: 502 }), 'Export failed. Try again.'],
    ['is not a failure when the share sheet is closed', async () => { throw new DOMException('closed', 'AbortError'); }, null],
  ])('%s', async (_, answer, message) => {
    usePlanStore.setState({ plan: makePlan() });
    vi.stubGlobal('fetch', vi.fn(answer));
    try {
      await usePlanStore.getState().exportPlan({ 1: 'Rice' });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(usePlanStore.getState()).toMatchObject({ isExporting: false, exportError: message });
  });
});

describe('skipping a meal', () => {
  const at = (key: string) => usePlanStore.getState().plan!.slots.find((s) => `${s.day}-${s.meal_slot}` === key)!;
  const others = (key: string) => usePlanStore.getState().plan!.slots.filter((s) => `${s.day}-${s.meal_slot}` !== key);
  const noBreakfast = () => db.rules.add({
    name: 'No breakfast', enabled: true, created_at: '', spec: { template: 'skip_meal', params: { scope: { meals: ['breakfast'] } } },
  } as RuleRecord);

  beforeEach(async () => {
    await db.rules.clear();
    await db.components.clear();
    await storeRice();
  });

  it('empties the meal, lets its locks go, keeps the rest of the week and stores it', async () => {
    usePlanStore.setState({ plan: makePlan(), locks: { 'monday-lunch': [1], 'monday-dinner': [1] } });
    const before = others('monday-lunch');
    await usePlanStore.getState().skipMeal('monday-lunch');
    expect(at('monday-lunch')).toEqual({ day: 'monday', meal_slot: 'lunch', parts: { [P.base]: [], [P.curry]: [], [P.subzi]: [], [P.extra]: [] }, skipped: true });
    others('monday-lunch').forEach((s, i) => expect(s).toBe(before[i]));
    expect(usePlanStore.getState().locks).toEqual({ 'monday-dinner': [1] });
    expect(usePlanStore.getState().problems.filter((p) => p.level === 'hard')).toEqual([]);
    await vi.waitFor(async () => expect((await db.saved_plans.toArray())[0]?.slots.slots[1].skipped).toBe(true));
  });

  it('says so when the rest of the week now misses what a rule asks for', async () => {
    await db.rules.add({ name: 'Rice at 21 meals', enabled: true, created_at: '', spec: { template: 'limit', params: { match: { field: 'id', op: 'eq', value: 1 }, per: 'week', min: 21 } } } as RuleRecord);
    usePlanStore.setState({ plan: makePlan() });
    await usePlanStore.getState().skipMeal('monday-lunch');
    expect(usePlanStore.getState().problems.filter((p) => p.level === 'hard')).toHaveLength(1);
  });

  it('is kept by Regenerate, and undone by Plan this meal with the other meals as they are', async () => {
    usePlanStore.setState({ plan: makePlan() });
    await usePlanStore.getState().skipMeal('monday-lunch');
    await usePlanStore.getState().regenerate();
    expect(at('monday-lunch').skipped).toBe(true);
    expect(others('monday-lunch').every((s) => !s.skipped && s.parts[P.base].length === 1)).toBe(true);

    const before = others('monday-lunch');
    await usePlanStore.getState().planMeal('monday-lunch');
    expect(at('monday-lunch').skipped).toBeUndefined();
    expect(at('monday-lunch').parts[P.base]).toEqual([1]);
    others('monday-lunch').forEach((s, i) => expect(s).toBe(before[i]));
  });

  it('a rule skips its meals on Regenerate; one planned by hand stays planned, and deleting the rule brings the others back', async () => {
    const id = await noBreakfast();
    usePlanStore.setState({ plan: makePlan() });
    await usePlanStore.getState().regenerate();
    expect(at('monday-breakfast')).toMatchObject({ skipped: true, skippedBy: id });
    await usePlanStore.getState().planMeal('monday-breakfast');
    await usePlanStore.getState().regenerate();
    expect(at('monday-breakfast').parts[P.base]).toEqual([1]);
    expect(at('tuesday-breakfast').skipped).toBe(true);
    await db.rules.clear();
    await usePlanStore.getState().regenerate();
    expect(usePlanStore.getState().plan!.slots.some((s) => s.skipped || s.unskipped)).toBe(false);
  });

  it('picking a dish elsewhere leaves a skipped meal alone, and none can be picked into it', async () => {
    usePlanStore.setState({ plan: makePlan() });
    await usePlanStore.getState().skipMeal('monday-lunch');
    usePlanStore.getState().swapDish('monday-lunch', P.base, 1);
    expect(at('monday-lunch').parts[P.base]).toEqual([]);
    const picked = at('monday-dinner');
    usePlanStore.getState().swapDish('monday-dinner', P.base, 1, 1);
    await vi.waitFor(() => expect(at('monday-dinner')).not.toBe(picked));
    await vi.waitFor(() => expect(usePlanStore.getState().problems.filter((p) => p.level === 'hard')).toEqual([]));
    expect(at('monday-lunch').skipped).toBe(true);
  });

  it('does nothing on a past week', async () => {
    const plan = makePlan();
    usePlanStore.setState({ plan, isReadOnly: true });
    await usePlanStore.getState().skipMeal('monday-lunch');
    expect(usePlanStore.getState().plan).toBe(plan);
  });

  it('the exported image says Skipped', async () => {
    usePlanStore.setState({ plan: makePlan() });
    await usePlanStore.getState().skipMeal('monday-lunch');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 500 }));
    await usePlanStore.getState().exportPlan({ 1: 'Rice' });
    const { slots } = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)) as { slots: { text: string }[] };
    expect(slots.slice(0, 3).map((s) => s.text)).toEqual(['Rice', 'Skipped', 'Rice']);
  });
});

describe('having a dish again', () => {
  const [RICE, ROTI, SAMBAR, DAL, PAPAD, BEANS] = [1, 2, 20, 21, 40, 30];
  const at = (key: string) => usePlanStore.getState().plan!.slots.find((s) => `${s.day}-${s.meal_slot}` === key)!;
  const curries = (key: string) => at(key).parts[P.curry];
  const leftovers = () => Object.fromEntries(usePlanStore.getState().plan!.slots.flatMap((s) => (s.leftovers ? [[`${s.day}-${s.meal_slot}`, s.leftovers]] : [])));
  const hard = () => usePlanStore.getState().problems.filter((p) => p.level === 'hard');
  const store = () => usePlanStore.getState();
  const again = (to: MealKey) => store().haveAgain('tuesday-lunch', SAMBAR, to);
  /** Waits for the re-plan a dish picked by hand starts. */
  const swap = async (key: MealKey, part: number, dish: number, replacing?: number) => {
    const generated = vi.spyOn(planningService, 'generatePlan');
    store().swapDish(key, part, dish, replacing);
    const picked = at(key);
    await vi.waitFor(() => expect(at(key)).not.toBe(picked));
    generated.mockRestore();
  };
  const SOURCE = { [SAMBAR]: 'tuesday-lunch' };

  beforeEach(async () => {
    await db.rules.clear();
    await db.components.clear();
    const dish = (id: number, name: string, part_id: number) => ({ id, name, part_id, tags: {}, created_at: '' });
    await db.components.bulkPut([
      dish(RICE, 'Rice', P.base), dish(ROTI, 'Roti', P.base), dish(SAMBAR, 'Sambar', P.curry), dish(DAL, 'Dal', P.curry),
      dish(PAPAD, 'Papad', P.extra), dish(BEANS, 'Beans', P.subzi),
    ]);
    const rules = [
      ...capRules(await getParts()),
      { name: 'No curry twice', spec: { template: 'no_repeat', params: { match: { field: 'part', op: 'eq', value: P.curry }, within: 'week' } } },
    ];
    await db.rules.bulkAdd(rules.map((r) => ({ ...r, enabled: true, created_at: '' })) as RuleRecord[]);
    // Rice at every meal, with Sambar for Tuesday lunch and Dal and Beans for Tuesday dinner.
    const plan = makePlan();
    plan.slots[4] = { ...plan.slots[4], parts: { ...plan.slots[4].parts, [P.curry]: [SAMBAR] } };
    plan.slots[5] = { ...plan.slots[5], parts: { ...plan.slots[5].parts, [P.curry]: [DAL], [P.subzi]: [BEANS] } };
    usePlanStore.setState({ plan });
  });

  it('takes the place of the curry there as a leftover, keeps the rest of the meal and the week, breaks no repeat rule, and is stored', async () => {
    const before = store().plan!.slots;
    await again('tuesday-dinner');
    expect(at('tuesday-dinner')).toMatchObject({ parts: { [P.base]: [RICE], [P.curry]: [SAMBAR], [P.subzi]: [BEANS] }, leftovers: SOURCE });
    store().plan!.slots.forEach((s, i) => { if (i !== 5) expect(s).toBe(before[i]); });
    expect(hard()).toEqual([]);
    expect(store().locks).toEqual({});
    await vi.waitFor(async () => expect((await getWeekPlan(store().currentWeekStart))?.slots.slots[5].leftovers).toEqual(SOURCE));
  });

  it('joins the dishes of a part that holds many', async () => {
    const plan = store().plan!;
    usePlanStore.setState({ plan: { slots: plan.slots.map((s, i) => (i === 4 ? { ...s, parts: { ...s.parts, [P.extra]: [PAPAD] } } : i === 5 ? { ...s, parts: { ...s.parts, [P.extra]: [99] } } : s)) } });
    await db.components.put({ id: 99, name: 'Pickle', part_id: P.extra, tags: {}, created_at: '' });
    await store().haveAgain('tuesday-lunch', PAPAD, 'tuesday-dinner');
    expect(at('tuesday-dinner').parts[P.extra]).toEqual([99, PAPAD]);
    expect(leftovers()).toEqual({ 'tuesday-dinner': { [PAPAD]: 'tuesday-lunch' } });
  });

  it('brings what the dish always comes with', async () => {
    await db.rules.add({ ...buildLink({ id: SAMBAR, name: 'Sambar' }, { mode: 'comes', target: { part: P.extra, kind: 'dish' }, values: [PAPAD], strength: 'always' }, await getParts()), enabled: true, created_at: '' } as RuleRecord);
    await again('tuesday-dinner');
    expect(at('tuesday-dinner').parts).toMatchObject({ [P.curry]: [SAMBAR], [P.extra]: [PAPAD] });
    expect(hard().filter((p) => p.day === 'tuesday' && p.meal === 'dinner')).toEqual([]);

    // The side it brought leaves with it, and Beans, which it did not bring, stays.
    await store().removeLeftover('tuesday-dinner', SAMBAR);
    expect(at('tuesday-dinner').parts).toMatchObject({ [P.base]: [RICE], [P.subzi]: [BEANS], [P.extra]: [] });
  });

  it('a dish of the first part takes its place too, and is not a second main dish', async () => {
    await swap('tuesday-lunch', P.base, ROTI, RICE);
    await store().haveAgain('tuesday-lunch', ROTI, 'wednesday-lunch');
    expect(at('wednesday-lunch').parts[P.base]).toEqual([ROTI]);
    expect(leftovers()).toEqual({ 'wednesday-lunch': { [ROTI]: 'tuesday-lunch' } });
  });

  it('a meal that has the dish already becomes the leftover, with nothing else changed', async () => {
    const plan = store().plan!;
    usePlanStore.setState({ plan: { slots: plan.slots.map((s, i) => (i === 7 ? { ...s, parts: { ...s.parts, [P.curry]: [SAMBAR] } } : s)) }, locks: { 'wednesday-lunch': [SAMBAR] } });
    const was = at('wednesday-lunch');
    await again('wednesday-lunch');
    expect(at('wednesday-lunch')).toEqual({ ...was, leftovers: SOURCE });
    expect(store().locks).toEqual({});
    expect(hard()).toEqual([]);
  });

  it('does not go into a skipped meal, over a locked dish, into an earlier meal, or on a past week', async () => {
    await store().skipMeal('wednesday-lunch');
    store().setLock('tuesday-dinner', DAL, true);
    const plan = store().plan;
    await again('wednesday-lunch');
    await again('tuesday-dinner');
    await again('monday-lunch');
    usePlanStore.setState({ isReadOnly: true });
    await again('thursday-lunch');
    expect(store().plan).toBe(plan);
  });

  it('Regenerate keeps it and the dish it comes from, with no lock and no broken rule', async () => {
    await again('wednesday-lunch');
    store().lockDay('wednesday');
    expect(store().locks['wednesday-lunch']).toEqual([RICE]);
    store().unlockDay('wednesday');
    for (let i = 0; i < 3; i++) await store().regenerate();
    expect(curries('tuesday-lunch')).toEqual([SAMBAR]);
    expect(curries('wednesday-lunch')).toEqual([SAMBAR]);
    expect(leftovers()).toEqual({ 'wednesday-lunch': SOURCE });
    expect(store().locks).toEqual({});
    expect(store().droppedLocks).toBe(0);
    expect(hard()).toEqual([]);
  });

  it('stays when another first dish is picked for either meal', async () => {
    await again('tuesday-dinner');
    await swap('tuesday-lunch', P.base, ROTI, RICE);
    await swap('tuesday-dinner', P.base, ROTI, RICE);
    expect([curries('tuesday-lunch'), curries('tuesday-dinner')]).toEqual([[SAMBAR], [SAMBAR]]);
    expect(leftovers()).toEqual({ 'tuesday-dinner': SOURCE });
  });

  it.each([['swapped out', () => swap('tuesday-lunch', P.curry, DAL, SAMBAR)], ['skipped with its meal', () => store().skipMeal('tuesday-lunch')]])(
    'when the dish it comes from is %s, the next meal cooks it', async (_, change) => {
      await again('tuesday-dinner');
      await again('thursday-lunch');
      await change();
      expect([curries('tuesday-dinner'), curries('thursday-lunch')]).toEqual([[SAMBAR], [SAMBAR]]);
      expect(leftovers()).toEqual({ 'thursday-lunch': { [SAMBAR]: 'tuesday-dinner' } });
    });

  it('is gone when it is swapped out or its meal is skipped, and the dish it came from is an ordinary one', async () => {
    await again('tuesday-dinner');
    await again('thursday-lunch');
    await swap('tuesday-dinner', P.curry, DAL, SAMBAR);
    await store().skipMeal('thursday-lunch');
    expect(leftovers()).toEqual({});
    expect(curries('tuesday-lunch')).toEqual([SAMBAR]);
    await db.components.delete(DAL);
    const generated = vi.spyOn(planningService, 'generatePlan');
    await store().regenerate();
    // Free again: nothing holds Sambar at Tuesday lunch. The planner may still put it there by chance.
    expect(generated).toHaveBeenCalledExactlyOnceWith({ pins: {}, meals: { 'thursday-lunch': 'skip' }, leftovers: {} });
    generated.mockRestore();
  });

  it('having a leftover again counts from the meal it was cooked for', async () => {
    await again('tuesday-dinner');
    await store().haveAgain('tuesday-dinner', SAMBAR, 'wednesday-lunch');
    expect(leftovers()).toEqual({ 'tuesday-dinner': SOURCE, 'wednesday-lunch': SOURCE });
  });

  it('Remove takes it out and leaves the rest of the meal and the week', async () => {
    await again('tuesday-dinner');
    const before = store().plan!.slots;
    await store().removeLeftover('tuesday-dinner', SAMBAR);
    expect(leftovers()).toEqual({});
    expect(at('tuesday-dinner').parts).toMatchObject({ [P.base]: [RICE], [P.subzi]: [BEANS] });
    expect(curries('tuesday-dinner')).not.toContain(SAMBAR);
    store().plan!.slots.forEach((s, i) => { if (i !== 5) expect(s).toBe(before[i]); });
    expect(hard()).toEqual([]);
  });

  it('Remove on the first dish plans the meal a new one', async () => {
    await swap('tuesday-lunch', P.base, ROTI, RICE);
    await store().haveAgain('tuesday-lunch', ROTI, 'wednesday-lunch');
    await store().removeLeftover('wednesday-lunch', ROTI);
    expect(at('wednesday-lunch').parts[P.base]).toHaveLength(1);
    expect(leftovers()).toEqual({});
  });

  it('a dish deleted from the library is gone from both meals at the next Regenerate', async () => {
    await again('tuesday-dinner');
    await db.components.delete(SAMBAR);
    await store().regenerate();
    expect(store().plan!.slots.some((s) => Object.values(s.parts).flat().includes(SAMBAR))).toBe(false);
    expect(leftovers()).toEqual({});
  });

  it('a skip rule added later leaves both meals planned', async () => {
    await again('wednesday-lunch');
    await db.rules.add({ name: 'No lunch', enabled: true, created_at: '', spec: { template: 'skip_meal', params: { scope: { meals: ['lunch'] } } } } as RuleRecord);
    await store().regenerate();
    expect(store().plan!.slots.filter((s) => s.meal_slot === 'lunch' && !s.skipped).map((s) => s.day)).toEqual(['tuesday', 'wednesday']);
    expect(leftovers()).toEqual({ 'wednesday-lunch': SOURCE });
  });

  it('is bought for once, kept by a backup, and named in the image', async () => {
    await db.components.update(SAMBAR, { ingredients: ['Toor dal'] });
    await db.components.update(RICE, { ingredients: ['Rice'] });
    await again('tuesday-dinner');
    const dishes = await db.components.toArray();
    const toBuy = (plan: WeeklyPlan) => buildShoppingList({ plan, dishes, ingredients: [], list: undefined }).sections.flatMap((s) => s.items.map((i) => i.name));
    expect(toBuy(store().plan!)).toEqual(['Rice', 'Toor dal']);
    // The dinner alone asks for nothing: the dal is bought for lunch.
    expect(toBuy({ slots: [at('tuesday-dinner')] })).toEqual(['Rice']);

    const week = store().currentWeekStart;
    await vi.waitFor(async () => expect((await getWeekPlan(week))?.slots).toEqual(store().plan));
    const snapshot = await takeSnapshot();
    await db.saved_plans.clear();
    await restoreSnapshot(JSON.parse(JSON.stringify(snapshot)));
    expect((await getWeekPlan(week))?.slots).toEqual(store().plan);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 500 }));
    await store().exportPlan({ [RICE]: 'Rice', [SAMBAR]: 'Sambar' });
    const { slots } = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)) as { slots: { text: string }[] };
    expect([slots[4].text, slots[5].text]).toEqual(['Rice, Sambar', 'Rice, Sambar (leftover)']);
  });
});
