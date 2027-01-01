import { beforeEach, describe, expect, it } from 'vitest';
import { vi } from 'vitest';
import { db } from '@/db/client';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import { all, is } from '@/planner';
import { STRENGTH_COST } from '@/rules';
import { addRule, saveComponent } from '@/services/food-db';
import * as planning from '@/services/planning';
import { generatePlan } from '@/services/planning';
import { getWeekPlan } from '@/services/plan-db';
import { getISOWeekStart } from '@/services/week-utils';
import { getParts, getTagGroups } from '@/services/parts-db';
import { addPart, deletePart } from '@/services/parts-edit';
import { addTagGroup, addTagValue, deleteTagGroup } from '@/services/tag-groups-db';
import { usePlanStore } from '@/stores/plan-store';
import type { PlanSlot } from '@/types/plan';

// Stage 5 acceptance: a library of Main, Side and Dessert with a "Spice level" tag group of the user's own, built
// through the services the screens call, plans a week and survives a lock and a swap, with no code naming a part.

let MAIN = 0, SIDE = 0, DESSERT = 0, SPICE = 0;
const MILD = 1, HOT = 2;
const ids: Record<string, number> = {};

async function dish(name: string, part: number, spice?: number) {
  ids[name] = await saveComponent(undefined, { name, part_id: part, tags: spice ? { [SPICE]: [spice] } : {}, frequency: 'normal', created_at: '' });
}

beforeEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(db.tables.map((t) => t.clear()));
  // Start from the starting library, then replace its parts and groups with the user's own.
  const { parts, tagGroups } = await ensurePartsAndTagGroups();
  for (const p of parts) await deletePart(p.id);
  for (const g of tagGroups) await deleteTagGroup(g.id);
  MAIN = await addPart('Main');
  SIDE = await addPart('Side');
  DESSERT = await addPart('Dessert');
  SPICE = await addTagGroup({ name: 'Spice level', multiple: false });
  await addTagValue(SPICE, 'Mild');
  await addTagValue(SPICE, 'Hot');
  for (const n of ['Biryani', 'Pulao', 'Khichdi', 'Dosa']) await dish(n, MAIN);
  for (const [n, s] of [['Raita', MILD], ['Cucumber Salad', MILD], ['Kosambari', MILD], ['Curd', MILD], ['Mirchi Salan', HOT], ['Pepper Fry', HOT], ['Chilli Pickle', HOT]] as const) await dish(n, SIDE, s);
  for (const n of ['Kheer', 'Gulab Jamun']) await dish(n, DESSERT);
  const rule = (name: string, spec: Parameters<typeof addRule>[0]['spec']) => addRule({ name, enabled: true, created_at: '', spec });
  await rule('Every meal has a Side', { template: 'require', params: { match: is('part', SIDE), min: 1, strength: 'must' } });
  await rule('At most one Side per meal', { template: 'limit', params: { match: is('part', SIDE), per: 'meal', max: 1, strength: 'must' } });
  await rule('Dinner has a Dessert', { template: 'require', params: { match: is('part', DESSERT), min: 1, scope: { meals: ['dinner'] }, strength: 'must' } });
  // "Usually" avoid Hot Sides at breakfast, written the way the rule form writes it.
  await rule('Avoid Hot Sides at breakfast', {
    template: 'exclude',
    params: { match: all(is('part', SIDE), is('tags', `${SPICE}:${HOT}`)), scope: { meals: ['breakfast'] }, strength: 'prefer', cost: STRENGTH_COST.usually },
  });
  usePlanStore.setState({ plan: null, locks: {}, paired: [], droppedLocks: 0, isReadOnly: false, isGenerating: false });
});

const hotSides = () => new Set(Object.values(ids).filter((id) => [ids['Mirchi Salan'], ids['Pepper Fry'], ids['Chilli Pickle']].includes(id)));
const slotOf = (slots: PlanSlot[], key: string) => slots.find((s) => `${s.day}-${s.meal_slot}` === key)!;

describe('Stage 5 acceptance: a Main, Side and Dessert library', () => {
  it('has the parts and group the user made, and nothing else', async () => {
    expect((await getParts()).map((p) => p.name)).toEqual(['Main', 'Side', 'Dessert']);
    expect((await getTagGroups()).map((g) => g.name)).toEqual(['Spice level']);
  });

  it('plans a week with a dish in each part and honours the Spice level rule', async () => {
    const outcome = await generatePlan({ seed: 1 });
    expect(outcome.plan.slots).toHaveLength(21);
    expect(outcome.ruleIssues).toEqual([]);
    expect(outcome.problems.filter((p) => p.level === 'hard')).toEqual([]);
    for (const s of outcome.plan.slots) {
      expect(s.parts[MAIN]).toHaveLength(1);
      expect(s.parts[SIDE]).toHaveLength(1);
      if (s.meal_slot === 'dinner') expect(s.parts[DESSERT]?.length).toBeGreaterThan(0);
      if (s.meal_slot === 'breakfast') expect(hotSides().has(s.parts[SIDE][0])).toBe(false);
    }
    // Each part is used somewhere in the week.
    for (const part of [MAIN, SIDE, DESSERT]) expect(outcome.plan.slots.some((s) => (s.parts[part] ?? []).length > 0)).toBe(true);
  });

  it('keeps a locked dish through Regenerate and a swapped dish through its re-plan', async () => {
    usePlanStore.setState({ plan: (await generatePlan({ seed: 1 })).plan });
    const store = usePlanStore.getState();
    const lockedMain = usePlanStore.getState().plan!.slots.find((s) => s.day === 'monday' && s.meal_slot === 'dinner')!.parts[MAIN][0];
    store.setLock('monday-dinner', lockedMain, true);
    expect(usePlanStore.getState().locks).toEqual({ 'monday-dinner': [lockedMain] });

    await usePlanStore.getState().regenerate();
    const afterRegenerate = usePlanStore.getState();
    expect(slotOf(afterRegenerate.plan!.slots, 'monday-dinner').parts[MAIN]).toEqual([lockedMain]);
    expect(afterRegenerate.locks).toEqual({ 'monday-dinner': [lockedMain] });

    // Swap Tuesday's breakfast Side for a Mild one by hand: the meal is re-planned around the pick.
    const before = slotOf(afterRegenerate.plan!.slots, 'tuesday-breakfast');
    const pick = [ids['Raita'], ids['Curd']].find((id) => id !== before.parts[SIDE][0])!;
    const replans = vi.spyOn(planning, 'generatePlan');
    usePlanStore.getState().swapDish('tuesday-breakfast', SIDE, pick, before.parts[SIDE][0]);
    // The swap re-plans the meal in two passes (the pick is not in the first part); wait for both to land.
    await vi.waitFor(() => expect(replans).toHaveBeenCalledTimes(2));
    await Promise.all(replans.mock.results.map((r) => r.value));
    await new Promise((r) => setTimeout(r, 0));
    const after = usePlanStore.getState();
    expect(slotOf(after.plan!.slots, 'tuesday-breakfast').parts[SIDE]).toEqual([pick]);
    expect(slotOf(after.plan!.slots, 'tuesday-breakfast').parts[MAIN]).toHaveLength(1);
    expect(slotOf(after.plan!.slots, 'tuesday-breakfast').parts[MAIN]).toEqual(before.parts[MAIN]);
    // The lock survived the swap, and the stored plan holds both.
    expect(slotOf(after.plan!.slots, 'monday-dinner').parts[MAIN]).toEqual([lockedMain]);
    expect(after.locks).toEqual({ 'monday-dinner': [lockedMain] });
    await vi.waitFor(async () => expect((await getWeekPlan(getISOWeekStart(new Date())))?.locks).toEqual({ 'monday-dinner': [lockedMain] }));
  });
});
