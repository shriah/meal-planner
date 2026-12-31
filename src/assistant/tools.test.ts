import { describe, expect, it } from 'vitest';
import { is } from '@/planner';
import type { DishLink, RuleRecord } from '@/rules';
import type { ComponentRecord } from '@/types/component';
import { MAX_LIST_ITEMS } from './limits';
import type { AssistantData } from './retrieve';
import { TOOL_DECLARATIONS, problemsForSlot, runTool, slotDishes } from './tools';
import type { PlanProblem } from '@/services/plan-generation';
import { capRules, dayRule, linkRule as buildLink, HAND_TEMPLATE_IDS } from '@/rules';
import { ALL_DAYS, type PlanSlot, type WeeklyPlan as PartWeek } from '@/types/plan';
import { upgradeSlot, type LegacyWeeklyPlan as WeeklyPlan } from '@/db/plan-upgrade';
import type { TagGroupRecord } from '@/types/tags';
import { MEALS } from '@/planner';
import type { ToolContext } from './types';
import { TEST_PART_RECORDS, TEST_TAG_GROUPS, withParts } from '@/services/test-input';
import { TEST_RULE_PARTS } from '@/rules/test-parts';

// The converted parts, ids 1 to 4 (Base, Curry, Subzi, Extras), as link targets.
const LINK_TARGET = {
  base_dish: { part: 1, kind: 'dish' }, curry_dish: { part: 2, kind: 'dish' }, subzi_dish: { part: 3, kind: 'dish' }, extra_dish: { part: 4, kind: 'dish' },
  base_category: { part: 1, kind: 'category' }, extra_category: { part: 4, kind: 'category' }, curry_category: { part: 2, kind: 'category' },
} as const;
const linkRule = (owner: { id: number; name: string }, link: Parameters<typeof buildLink>[1]) => buildLink(owner, link, TEST_RULE_PARTS.list);

const dish = (id: number, name: string, extra: Partial<ComponentRecord> = {}): ComponentRecord =>
  ({ id, name, part_id: 2, tags: { 1: [1] }, notes: 'secret notes', created_at: '', ...extra });
const rule = (id: number, componentId: number): RuleRecord =>
  ({ id, name: `Rule ${id}`, enabled: id % 2 === 0, spec: { template: 'exclude', params: { match: is('id', componentId) } } as RuleRecord['spec'], created_at: '' });
/** A week as legacy meals (one base, curry and subzi, many extras) or by part; a legacy one is stored by part on the test parts. */
type AnyWeek = WeeklyPlan | PartWeek;
const byPart = (plan: AnyWeek): PartWeek =>
  ({ slots: plan.slots.map((s) => ('parts' in s ? s : upgradeSlot(s, TEST_RULE_PARTS.legacy))) });
type Over = Omit<Partial<AssistantData>, 'plan'> & { plan?: AnyWeek };
const ctxOf = ({ plan, ...over }: Over = {}): ToolContext => ({
  data: { tagGroups: TEST_TAG_GROUPS, ...withParts({ library: [], categories: [], rules: [], ...over }), ...(plan ? { plan: byPart(plan) } : {}) },
  compare: async () => { throw new Error('unused'); },
});

// A seeded library holds the "At most one Curry/Subzi per meal" rules; the pairing checks read them to know a part holds one dish.
const ctxCapped = (over: Over = {}): ToolContext =>
  ctxOf({ ...over, rules: [...(over.rules ?? []), ...capRules(TEST_RULE_PARTS.list).map((c, i) => ({ ...c, id: 9000 + i, enabled: true, created_at: '' }) as RuleRecord)] });

describe('tool registry', () => {
  it('declares the closed set of ten tools', () => {
    expect(TOOL_DECLARATIONS.map((t) => t.name)).toEqual([
      'search_dishes', 'get_rule', 'list_rules', 'get_plan', 'explain_rule', 'explain_plan_slot', 'propose_rule', 'propose_dish', 'propose_pairing', 'simulate_with_rule',
    ]);
  });

  it('rejects unknown tools', async () => {
    expect((await runTool('drop_tables', {}, ctxOf())).ok).toBe(false);
  });

  it('turns a throwing tool into ok:false', async () => {
    const ctx = ctxOf();
    Object.defineProperty(ctx.data, 'library', { get() { throw new Error('boom'); } });
    expect((await runTool('search_dishes', { query: 'paneer' }, ctx)).ok).toBe(false);
  });
});

describe('search_dishes', () => {
  it('returns ids, names and part only', async () => {
    const r = await runTool('search_dishes', { query: 'paneer' }, ctxOf({ library: [dish(1, 'Paneer Butter Masala'), dish(2, 'Dal')] }));
    expect(r).toEqual({ ok: true, data: { dishes: [{ id: 1, name: 'Paneer Butter Masala', part: 'Curry' }] } });
    expect(JSON.stringify(r)).not.toContain('secret');
  });

  it('caps at 20 and reports the remainder', async () => {
    const library = Array.from({ length: 25 }, (_, i) => dish(i + 1, `Paneer ${i}`));
    const r = await runTool('search_dishes', { query: 'paneer' }, ctxOf({ library }));
    const data = (r as { ok: true; data: { dishes: unknown[]; more?: number } }).data;
    expect(data.dishes).toHaveLength(MAX_LIST_ITEMS);
    expect(data.more).toBe(5);
  });

  it('rejects bad args', async () => {
    expect((await runTool('search_dishes', {}, ctxOf())).ok).toBe(false);
    expect((await runTool('search_dishes', { query: 5 }, ctxOf())).ok).toBe(false);
  });
});

describe('get_rule', () => {
  it('describes a rule using library names', async () => {
    const r = await runTool('get_rule', { id: 10 }, ctxOf({ library: [dish(1, 'Pulao')], rules: [rule(10, 1)] }));
    expect(r.ok).toBe(true);
    const data = (r as { ok: true; data: Record<string, unknown> }).data;
    expect(data).toMatchObject({ id: 10, name: 'Rule 10', enabled: true });
    expect(String(data.description)).toContain('Pulao');
  });

  it('fails for a missing rule', async () => {
    expect(await runTool('get_rule', { id: 999 }, ctxOf())).toEqual({ ok: false, error: 'no rule 999' });
  });
});

describe('list_rules', () => {
  it('lists id, name, description, enabled', async () => {
    const r = await runTool('list_rules', {}, ctxOf({ library: [dish(1, 'Pulao')], rules: [rule(10, 1)] }));
    expect(r).toMatchObject({ ok: true, data: { rules: [{ id: 10, name: 'Rule 10', enabled: true }] } });
    expect(JSON.stringify(r)).not.toContain('"spec"');
  });

  it('caps and counts the remainder, JSON-safe', async () => {
    const rules = Array.from({ length: 23 }, (_, i) => rule(i + 1, 1));
    const r = await runTool('list_rules', {}, ctxOf({ library: [dish(1, 'Pulao')], rules }));
    const data = (r as { ok: true; data: { rules: unknown[]; more?: number } }).data;
    expect(data.rules).toHaveLength(MAX_LIST_ITEMS);
    expect(data.more).toBe(3);
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });
});

describe('declarations', () => {
  type Schema = { type?: string; properties?: Record<string, Schema>; items?: Schema };
  /** Every schema node, nested properties and array items included, with its path. */
  const nodes = (s: Schema | undefined, path: string): [string, Schema][] =>
    s ? [[path, s], ...Object.entries(s.properties ?? {}).flatMap(([k, v]) => nodes(v, `${path}.${k}`)), ...nodes(s.items, `${path}[]`)] : [];

  it('never send an object schema without properties, at any depth', () => {
    for (const t of TOOL_DECLARATIONS) {
      for (const [path, n] of nodes(t.parameters as Schema | undefined, t.name)) {
        if (n.type === 'object') expect(Object.keys(n.properties ?? {}).length, path).toBeGreaterThan(0);
      }
    }
  });

  it('declares spec as JSON text listing every template', () => {
    for (const name of ['propose_rule', 'simulate_with_rule']) {
      const spec = (TOOL_DECLARATIONS.find((t) => t.name === name)!.parameters as Schema & { properties: Record<string, { type: string; description: string }> }).properties.spec;
      expect(spec.type, name).toBe('string');
      expect(spec.description).toMatch(/JSON text of the rule spec/);
      for (const id of HAND_TEMPLATE_IDS) expect(spec.description).toContain(id);
      expect(spec.description).not.toContain('comes_with');
    }
  });
});

describe('explain_plan_slot', () => {
  const pulao = dish(1, 'Pulao', 'base' as never);
  const owned = dayRule(pulao, ['tuesday']);
  const planRule: RuleRecord = { id: 7, name: owned.name, spec: owned.spec, enabled: true, created_at: '' };
  const plan: WeeklyPlan = { slots: [
    { day: 'monday', meal_slot: 'lunch', base_id: 1, extra_ids: [] },
    { day: 'monday', meal_slot: 'dinner', base_id: 1, extra_ids: [] },
  ] };

  it('says so when there is no plan', async () => {
    expect(await runTool('explain_plan_slot', { day: 'monday', meal: 'lunch' }, ctxOf())).toEqual({ ok: true, data: { note: 'no plan' } });
  });

  it('rejects an invalid day or meal', async () => {
    const ctx = ctxOf({ plan });
    expect((await runTool('explain_plan_slot', { day: 'funday', meal: 'lunch' }, ctx)).ok).toBe(false);
    expect((await runTool('explain_plan_slot', { day: 'monday', meal: 'brunch' }, ctx)).ok).toBe(false);
  });

  it('returns that slot\'s problems under the current rules, with a note', async () => {
    const ctx = ctxOf({ library: [pulao], rules: [planRule], plan });
    const r = await runTool('explain_plan_slot', { day: 'monday', meal: 'lunch' }, ctx);
    expect(r.ok).toBe(true);
    const data = (r as { data: { problems: { ruleId?: number; meal?: string; day?: string }[]; note: string } }).data;
    expect(data.note).toMatch(/today.s rules/);
    expect(data.problems.some((p) => p.ruleId === 7 && p.day === 'monday' && p.meal === 'lunch')).toBe(true);
    expect(data.problems.every((p) => (p.day === undefined || p.day === 'monday') && (p.meal === undefined || p.meal === 'lunch'))).toBe(true);
  });

  it('reports deleted dishes instead of throwing', async () => {
    const ctx = ctxOf({ plan: { slots: [{ day: 'monday', meal_slot: 'lunch', base_id: 55, extra_ids: [] }] } });
    const r = await runTool('explain_plan_slot', { day: 'monday', meal: 'lunch' }, ctx);
    expect(r.ok).toBe(true);
    expect((r as { data: { missingDishIds: number[] } }).data.missingDishIds).toEqual([55]);
  });
});

describe('explain_rule', () => {
  const pulao = dish(1, 'Pulao', { part_id: 1 });
  const tuesdayOnly = dayRule(pulao, ['tuesday']);
  const stored = (over: Partial<RuleRecord> = {}): RuleRecord => ({ id: 7, name: tuesdayOnly.name, spec: tuesdayOnly.spec, enabled: true, created_at: '', ...over });
  const plan: WeeklyPlan = { slots: [{ day: 'monday', meal_slot: 'lunch', base_id: 1, extra_ids: [] }] };
  const explain = async (over: Over, id = 7) => {
    const r = await runTool('explain_rule', { id }, ctxOf({ library: [pulao], ...over }));
    return (r as { ok: true; data: { status: string; rule: { id: number }; brokenAt?: { day?: string; meal?: string }[]; missing?: string[] } }).data;
  };

  it('says where the current plan breaks an active rule, in one call', async () => {
    const data = await explain({ rules: [stored()], plan });
    expect(data.status).toBe('active, and the current plan breaks it');
    expect(data.brokenAt?.[0]).toMatchObject({ day: 'monday', meal: 'lunch' });
  });

  it('says when the plan follows the rule', async () => {
    const data = await explain({ rules: [stored()], plan: { slots: [{ day: 'tuesday', meal_slot: 'lunch', base_id: 1, extra_ids: [] }] } });
    expect(data.status).toBe('active, and the current plan follows it');
    expect(data.brokenAt).toEqual([]);
  });

  it('says why a rule is ignored: switched off, or pointing at a deleted dish', async () => {
    expect((await explain({ rules: [stored({ enabled: false })], plan })).status).toMatch(/switched off/);
    const gone = dayRule({ id: 99, name: 'Gone' }, ['tuesday']);
    const data = await explain({ rules: [stored({ spec: gone.spec })], plan });
    expect(data.status).toMatch(/no longer exist/);
    expect(data.missing?.length).toBeGreaterThan(0);
  });

  it('copes with no plan and with an unknown rule', async () => {
    expect((await explain({ rules: [stored()] })).status).toMatch(/no plan/);
    expect((await runTool('explain_rule', { id: 404 }, ctxOf())).ok).toBe(false);
  });
});

describe('problemsForSlot', () => {
  const p = (over: Partial<PlanProblem>): PlanProblem => ({ level: 'hard', reason: 'r', message: 'm', ...over });
  const week = p({ message: 'week' });
  const exact = p({ message: 'exact', day: 'monday', meal: 'lunch' });
  const dayOnly = p({ message: 'day', day: 'monday' });
  const mealOnly = p({ message: 'meal', meal: 'lunch' });
  const otherSlot = p({ message: 'other slot', day: 'monday', meal: 'dinner' });
  const otherDay = p({ message: 'other day', day: 'tuesday' });
  const otherMeal = p({ message: 'other meal', meal: 'dinner' });
  const inSlots = p({ message: 'in slots', level: 'soft', slots: [{ day: 'monday', meal: 'lunch' }] });
  const elsewhere = p({ message: 'elsewhere', level: 'soft', slots: [{ day: 'monday', meal: 'dinner' }] });
  const all = [week, exact, dayOnly, mealOnly, otherSlot, otherDay, otherMeal, inSlots, elsewhere];
  const kept = problemsForSlot(all, 'monday', 'lunch').map((x) => x.message);

  it('keeps a problem that lists its meals only for those meals', () => {
    expect(kept).toContain('in slots');
    expect(kept).not.toContain('elsewhere');
  });

  it('keeps week-level problems (no day, no meal), which includes window groups', () => expect(kept).toContain('week'));
  it('keeps problems at exactly that day and meal', () => expect(kept).toContain('exact'));
  it('keeps day-level problems for that day', () => expect(kept).toContain('day'));
  it('keeps meal-level problems for that meal', () => expect(kept).toContain('meal'));
  it('drops problems located elsewhere', () => expect(kept).toEqual(['week', 'exact', 'day', 'meal', 'in slots']));
});

describe('explain_plan_slot: dishes and why not', () => {
  const pulao = dish(1, 'Pulao', { part_id: 1 });
  const rice = dish(4, 'Jeera Rice', { part_id: 1 });
  const dal = dish(2, 'Dal Tadka');
  const chole = dish(3, 'Chole');
  const raita = dish(5, 'Raita', { part_id: 4 });
  const library = [pulao, rice, dal, chole, raita];
  const plan: WeeklyPlan = { slots: [
    { day: 'monday', meal_slot: 'lunch', base_id: 1, curry_id: 2, extra_ids: [5] },
    { day: 'tuesday', meal_slot: 'dinner', base_id: 55, extra_ids: [] },
  ] };
  const noCholeMonday: RuleRecord = {
    id: 9, name: 'No chole on Monday', enabled: true, created_at: '',
    spec: { template: 'exclude', params: { match: is('id', 3), scope: { days: ['monday'] }, strength: 'must' } } as RuleRecord['spec'],
  };
  type Data = { dishes: unknown; whyNot?: { dish: { id: number; name: string }; part: string; blockedBy: { ruleId?: number }[]; note?: string } };
  const explain = async (args: object, over: Over = {}) =>
    runTool('explain_plan_slot', { day: 'monday', meal: 'lunch', ...args }, ctxOf({ library, plan, ...over }));

  it('returns the slot\'s dish names part by part', async () => {
    const r = await explain({});
    expect((r as { data: Data }).data.dishes).toEqual({ Base: ['Pulao'], Curry: ['Dal Tadka'], Extras: ['Raita'] });
  });

  it('marks a deleted dish in the slot instead of naming it', async () => {
    const r = await runTool('explain_plan_slot', { day: 'tuesday', meal: 'dinner' }, ctxOf({ library, plan }));
    expect((r as { data: Data }).data.dishes).toEqual({ Base: ['#55 (deleted)'] });
  });

  it('says the slot is empty when the plan has nothing there', async () => {
    const r = await runTool('explain_plan_slot', { day: 'friday', meal: 'breakfast' }, ctxOf({ library, plan }));
    expect((r as { data: Data }).data.dishes).toBeNull();
  });

  it('declares an optional dish argument (name or id)', () => {
    const d = TOOL_DECLARATIONS.find((t) => t.name === 'explain_plan_slot')!;
    const params = d.parameters as { properties: Record<string, { type: string }>; required: string[] };
    expect(params.properties.dish.type).toBe('string');
    expect(params.required).not.toContain('dish');
  });

  it('reports the rule a named dish would break in that slot', async () => {
    const r = await explain({ dish: 'chole' }, { rules: [noCholeMonday] });
    expect(r.ok).toBe(true);
    const why = (r as { data: Data }).data.whyNot!;
    expect(why.dish).toEqual({ id: 3, name: 'Chole' });
    expect(why.part).toBe('Curry');
    expect(why.blockedBy.some((p) => p.ruleId === 9)).toBe(true);
  });

  it('says no rule blocks a dish when none would be broken, pointing at variety and preferences', async () => {
    const r = await explain({ dish: 'Chole' });
    const why = (r as { data: Data }).data.whyNot!;
    expect(why.blockedBy).toEqual([]);
    expect(why.note).toMatch(/No rule blocks/);
    expect(why.note).toBe('No rule blocks Chole here; the planner chose other dishes this time.');
  });

  it('lists the dishes a pairing brought into the slot', async () => {
    const pongal = dish(10, 'Pongal', { part_id: 1 });
    const sambar = dish(11, 'Sambar');
    const owned = linkRule(sambar, { mode: 'serve', target: LINK_TARGET.base_dish, values: [10], strength: 'always' });
    const link = { id: 5, name: owned.name, spec: owned.spec, enabled: true, created_at: '', owner_component_id: 11 } as RuleRecord;
    const lib = [pongal, sambar, ...library];
    const r = await runTool('explain_plan_slot', { day: 'wednesday', meal: 'breakfast' }, ctxOf({
      library: lib, rules: [link],
      plan: { slots: [{ day: 'wednesday', meal_slot: 'breakfast', base_id: 10, curry_id: 11, extra_ids: [] }] },
    }));
    expect((r as { data: { pairedWith: unknown } }).data.pairedWith).toEqual([{ dish: 'Sambar', by: 'Pongal', how: 'Sambar is served with Pongal' }]);
    const w = await runTool('explain_plan_slot', { day: 'monday', meal: 'lunch', dish: 'Pongal' }, ctxOf({ library: lib, rules: [link], plan }));
    const why = (w as { data: Data }).data.whyNot!;
    expect(why.blockedBy).toEqual([]);
    expect(why.note).toBe('No rule blocks Pongal here; its paired dishes come with it.');
  });

  it('uses the neutral note for a base that brings nothing', async () => {
    const why = ((await explain({ dish: 'Jeera Rice' })) as { data: Data }).data.whyNot!;
    expect(why.note).toBe('No rule blocks Jeera Rice here; the planner chose other dishes this time.');
  });

  it('accepts a dish id as a number or numeric text', async () => {
    for (const dishArg of [3, '3']) {
      const why = ((await explain({ dish: dishArg }, { rules: [noCholeMonday] })) as { data: Data }).data.whyNot!;
      expect(why.dish.id).toBe(3);
    }
  });

  it('places an extra into the extras part', async () => {
    const why = ((await explain({ dish: 'raita' })) as { data: Data }).data.whyNot!;
    expect(why.part).toBe('Extras');
  });

  it('says so when the dish is already in that slot', async () => {
    const why = ((await explain({ dish: 'Dal Tadka' })) as { data: Data }).data.whyNot!;
    expect(why.note).toMatch(/already/);
  });

  it('fails with a pointer to search_dishes for an unknown dish', async () => {
    const r = await explain({ dish: 'Biryani' });
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/search_dishes/);
  });

  it('asks which dish when a name matches several, instead of guessing', async () => {
    const r = await explain({ dish: 'rice' }, { library: [...library, dish(6, 'Lemon Rice', { part_id: 1 })] });
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/Jeera Rice.*Lemon Rice|Lemon Rice.*Jeera Rice/);
  });

  it('works when another slot holds a deleted dish', async () => {
    const r = await explain({ dish: 'Jeera Rice' }, { rules: [noCholeMonday] });
    expect(r.ok).toBe(true);
    expect((r as { data: Data }).data.whyNot!.part).toBe('Base');
  });
});

describe('get_plan', () => {
  it('says so when there is no plan', async () => {
    expect(await runTool('get_plan', {}, ctxOf())).toEqual({ ok: true, data: { note: 'no plan' } });
  });

  it('lists each day\'s meals as dish names, grouped by day, within the list cap', async () => {
    const library = [dish(1, 'Pulao', { part_id: 1 }), dish(2, 'Dal')];
    const slots = ALL_DAYS.flatMap((day) => MEALS.map((meal) => ({ day, meal_slot: meal, base_id: 1, curry_id: 2, extra_ids: [] })));
    const r = await runTool('get_plan', undefined, ctxOf({ library, plan: { slots } }));
    const days = (r as { data: { days: { day: string; lunch?: string[] }[] } }).data.days;
    expect(days).toHaveLength(7);
    expect(days.length).toBeLessThanOrEqual(MAX_LIST_ITEMS);
    expect(days[0]).toEqual({ day: 'monday', breakfast: ['Pulao', 'Dal'], lunch: ['Pulao', 'Dal'], dinner: ['Pulao', 'Dal'] });
    expect(JSON.stringify(r)).not.toContain('secret');
  });

  it('marks deleted dishes and skips days without slots', async () => {
    const r = await runTool('get_plan', {}, ctxOf({ plan: { slots: [{ day: 'wednesday', meal_slot: 'dinner', base_id: 55, extra_ids: [] }] } }));
    expect((r as { data: unknown }).data).toEqual({ days: [{ day: 'wednesday', dinner: ['#55 (deleted)'] }] });
  });
});

describe('explain_plan_slot declaration and results', () => {
  const decl = TOOL_DECLARATIONS.find((t) => t.name === 'explain_plan_slot')!;
  const props = (decl.parameters as { properties: Record<string, { description: string }> }).properties;

  it('describes day and meal values in lowercase and has no dishId', () => {
    expect(props.day.description).toMatch(/monday.*sunday/);
    expect(props.day.description).not.toMatch(/Monday/);
    expect(props.meal.description).toMatch(/breakfast\|lunch\|dinner/);
    expect('dishId' in props).toBe(false);
  });

  it('accepts capitalised day and meal', async () => {
    const plan: WeeklyPlan = { slots: [{ day: 'monday', meal_slot: 'lunch', base_id: 1, extra_ids: [] }] };
    const r = await runTool('explain_plan_slot', { day: 'Monday', meal: 'Lunch' }, ctxOf({ library: [dish(1, 'Pulao')], plan }));
    expect(r.ok).toBe(true);
    expect((r as { data: { day: string } }).data.day).toBe('monday');
  });

  it('notes that problems may stem from a deleted dish when dishes are missing', async () => {
    const ctx = ctxOf({ plan: { slots: [{ day: 'monday', meal_slot: 'lunch', base_id: 55, extra_ids: [] }] } });
    const d = (await runTool('explain_plan_slot', { day: 'monday', meal: 'lunch' }, ctx) as { data: { deletedDishNote?: string } }).data;
    expect(d.deletedDishNote).toMatch(/deleted dish/);
    const ok = ctxOf({ library: [dish(1, 'Pulao')], plan: { slots: [{ day: 'monday', meal_slot: 'lunch', base_id: 1, extra_ids: [] }] } });
    expect(((await runTool('explain_plan_slot', { day: 'monday', meal: 'lunch' }, ok)) as { data: object }).data).not.toHaveProperty('deletedDishNote');
  });
});

describe('simulate_with_rule', () => {
  const spec = { template: 'exclude', params: { match: is('id', 2) } };
  const slot = (i: number) => ({ day: 'monday' as const, meal: 'lunch' as const, before: `A${i}`, after: `B${i}`, touchedByRule: i % 2 === 0 });
  const comparison = (n: number) => {
    const plan = { slots: [] };
    return { before: plan, after: plan, changes: Array.from({ length: n }, (_, i) => slot(i)), identical: n === 0, worse: false, newHardProblems: [] };
  };
  const withCompare = (n: number, calls: unknown[] = []): ToolContext => ({
    ...ctxOf(),
    compare: async (s, name) => { calls.push([s, name]); return comparison(n); },
  });

  it('declares name and spec', () => {
    const d = TOOL_DECLARATIONS.find((t) => t.name === 'simulate_with_rule')!;
    expect(Object.keys((d.parameters as { properties: object }).properties)).toEqual(['name', 'spec']);
  });

  it('returns a compact diff and a comparison effect', async () => {
    const calls: unknown[] = [];
    const r = await runTool('simulate_with_rule', { name: 'No paneer', spec }, withCompare(2, calls));
    expect(r.ok).toBe(true);
    const ok = r as { data: { identical: boolean; worse: boolean; changes: unknown[] }; effect?: { kind: string } };
    expect(ok.data).toMatchObject({ identical: false, worse: false });
    expect(ok.data.changes).toEqual([
      { day: 'monday', meal: 'lunch', before: 'A0', after: 'B0', touchedByRule: true },
      { day: 'monday', meal: 'lunch', before: 'A1', after: 'B1', touchedByRule: false },
    ]);
    expect(ok.effect?.kind).toBe('comparison');
    expect(calls).toHaveLength(1);
    expect((calls[0] as unknown[])[1]).toBe('No paneer');
  });

  it('caps the diff at 21 changes with a count of the rest', async () => {
    const r = (await runTool('simulate_with_rule', { name: 'x', spec }, withCompare(25))) as { data: { changes: unknown[]; more?: number } };
    expect(r.data.changes).toHaveLength(21);
    expect(r.data.more).toBe(4);
  });

  it('rejects an invalid spec without comparing', async () => {
    const calls: unknown[] = [];
    const r = await runTool('simulate_with_rule', { name: 'x', spec: { template: 'nope', params: {} } }, withCompare(1, calls));
    expect(r.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('accepts the spec as JSON text', async () => {
    const calls: unknown[] = [];
    const r = await runTool('simulate_with_rule', { name: 'x', spec: JSON.stringify(spec) }, withCompare(1, calls));
    expect(r.ok).toBe(true);
    expect((calls[0] as unknown[])[0]).toMatchObject({ template: 'exclude' });
  });

  it('rejects spec text that is not valid JSON without comparing, asking for valid JSON', async () => {
    const calls: unknown[] = [];
    const r = await runTool('simulate_with_rule', { name: 'x', spec: '{template: exclude' }, withCompare(1, calls));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/valid JSON/);
    expect(calls).toHaveLength(0);
  });

  it('refuses a comes_with spec, which only a dish form or propose_pairing makes, without comparing', async () => {
    const calls: unknown[] = [];
    const comes = linkRule({ id: 1, name: 'Idiyappam' }, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [2] }).spec;
    const r = await runTool('simulate_with_rule', { name: 'x', spec: comes }, withCompare(1, calls));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/comes_with/);
    expect(calls).toHaveLength(0);
  });

  it('turns a failing comparison into ok:false', async () => {
    const r = await runTool('simulate_with_rule', { name: 'x', spec }, ctxOf());
    expect(r).toEqual({ ok: false, error: 'unused' });
  });
});

describe('propose_rule', () => {
  const library = [dish(1, 'Sambar')];
  const good = { template: 'exclude', params: { match: is('id', 1), strength: 'must' } };

  it('returns a rule-draft effect for a valid spec', async () => {
    const r = await runTool('propose_rule', { name: ' No sambar ', spec: good }, ctxOf({ library }));
    expect(r.ok).toBe(true);
    const effect = (r as { effect?: { kind: string; draft: { name: string; spec: unknown } } }).effect;
    expect(effect?.kind).toBe('rule-draft');
    expect(effect?.draft.name).toBe('No sambar');
    expect((effect?.draft.spec as { template: string }).template).toBe('exclude');
  });

  it('rejects an unknown template without an effect', async () => {
    const r = await runTool('propose_rule', { name: 'x', spec: { template: 'nonsense', params: {} } }, ctxOf({ library }));
    expect(r.ok).toBe(false);
    expect(r).not.toHaveProperty('effect');
  });

  it('refuses a comes_with spec and points at propose_pairing', async () => {
    const lib = [dish(1, 'Idiyappam', { part_id: 1 }), dish(2, 'Kerala Stew')];
    const comes = linkRule({ id: 1, name: 'Idiyappam' }, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [2] }).spec;
    const r = await runTool('propose_rule', { name: 'x', spec: comes }, ctxOf({ library: lib }));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/propose_pairing/);
    expect(r).not.toHaveProperty('effect');
  });

  it('rejects a spec referencing a missing component', async () => {
    const r = await runTool('propose_rule', { name: 'x', spec: { template: 'exclude', params: { match: is('id', 999), strength: 'must' } } }, ctxOf({ library }));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain('component #999');
    expect(r).not.toHaveProperty('effect');
  });

  it('accepts the spec as JSON text', async () => {
    const r = await runTool('propose_rule', { name: 'No sambar', spec: JSON.stringify(good) }, ctxOf({ library }));
    expect(r.ok).toBe(true);
    expect((r as { effect?: { kind: string } }).effect?.kind).toBe('rule-draft');
  });

  it('rejects spec text that is not valid JSON, asking for valid JSON', async () => {
    const r = await runTool('propose_rule', { name: 'x', spec: 'not json' }, ctxOf({ library }));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/valid JSON/);
    expect(r).not.toHaveProperty('effect');
  });

  it('rejects a blank name', async () => {
    expect((await runTool('propose_rule', { name: '  ', spec: good }, ctxOf({ library }))).ok).toBe(false);
  });

  it('refuses a draft over dish types or old category fields, asking for part and category ids', async () => {
    const old = [
      is('componentType', 'curry'), is('role', 'curry'), is('base_category_id', 5), is('extra_category_id', 6), is('curry_category', 'lentil'),
    ];
    for (const leaf of old) {
      // Nested in a when matcher too, not only at the top of match.
      const spec = { template: 'skip_when', params: { when: { all: [is('id', 1), { not: leaf }] }, skip: [3], strength: 'must' } };
      const r = await runTool('propose_rule', { name: 'x', spec }, ctxOf({ library }));
      expect(r.ok, JSON.stringify(leaf)).toBe(false);
      expect((r as { error: string }).error).toMatch(/use part and category ids/);
      expect(r).not.toHaveProperty('effect');
    }
  });

  describe('tag values', () => {
    const group = TEST_TAG_GROUPS[0];
    const value = group.values[0];
    const tagLeaf = is('tags', `${group.id}:${value.id}`);
    const draftOver = (match: unknown) => ({ template: 'exclude', params: { match, strength: 'must' } });

    it('accepts a draft matching a tag value of a group in the library, and writes nothing', async () => {
      const r = await runTool('propose_rule', { name: 'No tag', spec: draftOver(tagLeaf) }, ctxOf({ library }));
      expect(r.ok).toBe(true);
      expect((r as { effect?: { kind: string } }).effect?.kind).toBe('rule-draft');
    });

    it('rejects an unknown tag group or value, naming it', async () => {
      const noGroup = await runTool('propose_rule', { name: 'x', spec: draftOver(is('tags', '999:1')) }, ctxOf({ library }));
      expect(noGroup.ok).toBe(false);
      expect((noGroup as { error: string }).error).toContain('tag #999:1');
      const noValue = await runTool('propose_rule', { name: 'x', spec: draftOver(is('tags', `${group.id}:999`)) }, ctxOf({ library }));
      expect(noValue.ok).toBe(false);
      expect((noValue as { error: string }).error).toContain(`tag #${group.id}:999`);
      expect(noValue).not.toHaveProperty('effect');
    });

    it('rejects a draft on an old tag field, naming tags as the replacement', async () => {
      for (const leaf of [is('protein_tag', 'fish'), is('dietary_tags', 'veg'), is('regional_tags', 'north-indian'), is('occasion_tags', 'festive')]) {
        const nested = { template: 'skip_when', params: { when: { all: [is('id', 1), { not: leaf }] }, skip: [3], strength: 'must' } };
        for (const [tool, spec] of [['propose_rule', nested], ['simulate_with_rule', draftOver(leaf)]] as const) {
          const r = await runTool(tool, { name: 'x', spec }, ctxOf({ library }));
          expect(r.ok, `${tool} ${JSON.stringify(leaf)}`).toBe(false);
          expect((r as { error: string }).error).toMatch(/use the tags field/);
          expect(r).not.toHaveProperty('effect');
        }
      }
    });
  });

  it('accepts a draft over a part and a category', async () => {
    const categories = [{ id: 5, name: 'rice-based', part_id: 1, created_at: '' }];
    const spec = { template: 'exclude', params: { match: { all: [is('part', 1), is('category', 5)] }, strength: 'must' } };
    const r = await runTool('propose_rule', { name: 'No rice-based', spec }, ctxOf({ library, categories }));
    expect(r.ok).toBe(true);
    expect((r as { data: { description: string } }).data.description).toContain('rice-based');
  });

  it('refuses a draft naming a deleted category or part, saying they do not exist', async () => {
    const byCategory = { template: 'exclude', params: { match: is('category', 77), strength: 'must' } };
    const r = await runTool('propose_rule', { name: 'x', spec: byCategory }, ctxOf({ library }));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/refers to things that do not exist: category #77/);
    const byPart = { template: 'no_repeat', params: { match: is('id', 1), parts: [9], strength: 'must' } };
    const p = await runTool('propose_rule', { name: 'x', spec: byPart }, ctxOf({ library }));
    expect((p as { error: string }).error).toMatch(/refers to things that do not exist: part #9/);
  });
});

describe('simulate_with_rule over old fields', () => {
  it('refuses a draft over a dish type without comparing', async () => {
    const calls: unknown[] = [];
    const ctx: ToolContext = { ...ctxOf(), compare: async () => { calls.push(1); throw new Error('compared'); } };
    const r = await runTool('simulate_with_rule', { name: 'x', spec: { template: 'exclude', params: { match: is('componentType', 'curry') } } }, ctx);
    expect((r as { error: string }).error).toMatch(/use part and category ids/);
    expect(calls).toHaveLength(0);
  });
});

describe('propose_dish', () => {
  // On the converted parts and tag groups: the draft names its part, category and tags, and the old fields they give.
  const categories = [
    { id: 1, name: 'rice-based', part_id: 1, created_at: '' },
    { id: 2, name: 'crunchy', part_id: 4, created_at: '' },
    { id: 3, name: 'paneer', part_id: 2, created_at: '' },
  ];
  const library = [dish(1, 'Sambar'), dish(2, 'Sambar', { part_id: 1 })];
  const ctx = () => ctxOf({ library, categories });
  const effectOf = (r: unknown) => (r as { effect?: { kind: string; draft: Record<string, unknown> } }).effect;

  it('drafts a curry with its category and tags, and no old fields, which the dish form does not read', async () => {
    const r = await runTool('propose_dish', { name: ' Palak Paneer ', part: 'curry', category: 'Paneer', tags: { dietary: ['veg'], Protein: ['paneer'] } }, ctx());
    expect(r.ok).toBe(true);
    expect(effectOf(r)).toEqual({
      kind: 'dish-draft',
      draft: { name: 'Palak Paneer', part_id: 2, category_id: 3, tags: { 1: [1], 2: [5] } },
    });
  });

  it('drafts a dish with the bases it is served with, resolved by name', async () => {
    const lib = [...library, dish(3, 'Idli', { part_id: 1 })];
    const r = await runTool('propose_dish', { name: 'Coconut Chutney', part: 'Extras', links: [{ part: 'Base', dishes: ['idli'], categories: ['Rice-Based'], strength: 'Often' }] }, ctxOf({ library: lib, categories }));
    expect(r.ok).toBe(true);
    expect((r as { effect: { links: unknown } }).effect.links).toEqual([
      { mode: 'serve', target: LINK_TARGET.base_dish, values: [3], strength: 'moderately' },
      { mode: 'serve', target: LINK_TARGET.base_category, values: [1], strength: 'moderately' },
    ]);
    expect((r as { data: { servedWith: string[] } }).data.servedWith).toEqual(['Idli', 'rice-based']);
  });

  it('refuses unknown bases, and serving a base with bases', async () => {
    const unknown = await runTool('propose_dish', { name: 'Chutney', part: 'Extras', links: [{ part: 'Base', dishes: ['Pesarattu'] }] }, ctx());
    expect(unknown.ok).toBe(false);
    expect((unknown as { error: string }).error).toContain('no base named "Pesarattu"');
    const base = await runTool('propose_dish', { name: 'Upma', part: 'Base', links: [{ part: 'Base', dishes: ['Sambar'] }] }, ctx());
    expect(base.ok).toBe(false);
  });

  it('resolves a category name of the part to its id', async () => {
    expect(effectOf(await runTool('propose_dish', { name: 'Jeera Rice', part: 'Base', category: 'Rice-Based' }, ctx()))?.draft).toMatchObject({ part_id: 1, category_id: 1 });
    expect(effectOf(await runTool('propose_dish', { name: 'Papad', part: 4, category: 'crunchy' }, ctx()))?.draft).toMatchObject({ part_id: 4, category_id: 2 });
  });

  it('lists the part\'s categories for an unknown name, creates none, and takes no category of another part', async () => {
    const r = await runTool('propose_dish', { name: 'Jeera Rice', part: 'Base', category: 'grainy' }, ctx());
    expect(r).toEqual({ ok: false, error: 'no category of Base named "grainy". Categories of Base: rice-based. Categories cannot be created here.' });
    expect((await runTool('propose_dish', { name: 'X', part: 'Curry', category: 'rice-based' }, ctx())).ok).toBe(false);
  });

  it('rejects an unknown tag value and lists the group\'s values', async () => {
    const r = await runTool('propose_dish', { name: 'X', part: 'Curry', tags: { Dietary: ['tasty'] } }, ctx());
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain('non-veg');
  });

  it('refuses two values of a group that takes one, and tags text that is not JSON', async () => {
    expect(await runTool('propose_dish', { name: 'X', part: 'Curry', tags: { Protein: ['paneer', 'dal'] } }, ctx())).toEqual({ ok: false, error: 'Protein takes one value; choose one of paneer, dal' });
    expect((await runTool('propose_dish', { name: 'X', part: 'Curry', tags: '{Protein' }, ctx()) as { error: string }).error).toMatch(/not valid JSON/);
  });

  it('rejects an unknown part, listing the parts', async () => {
    expect(await runTool('propose_dish', { name: 'X', part: 'dessert' }, ctx())).toEqual({ ok: false, error: 'no part named "dessert". Parts: Base, Curry, Subzi, Extras' });
  });

  it('rejects a duplicate in the same part, ignoring case and spacing', async () => {
    const r = await runTool('propose_dish', { name: '  SAMBAR ', part: 'Curry' }, ctx());
    expect(r).toEqual({ ok: false, error: 'already in the library: Sambar (Curry). Do not propose it again.' });
  });

  it('allows the same name in another part', async () => {
    expect((await runTool('propose_dish', { name: 'Sambar', part: 'Subzi' }, ctx())).ok).toBe(true);
  });

  it('flags near-duplicates but still drafts', async () => {
    const r = await runTool('propose_dish', { name: 'Sambhar rice', part: 'Base' }, ctxCapped({ library: [dish(1, 'Sambar'), dish(2, 'Dal')], categories }));
    expect(r.ok).toBe(true);
    expect((r as { data: { similarExisting: string[] } }).data.similarExisting).toEqual(['Sambar']);
    expect(effectOf(r)?.kind).toBe('dish-draft');
  });

  it('flags a name that contains an existing one and caps the list at five', async () => {
    const many = Array.from({ length: 8 }, (_, i) => dish(i + 1, `Paneer ${i}`));
    const r = await runTool('propose_dish', { name: 'Paneer', part: 'Subzi' }, ctxCapped({ library: many, categories }));
    expect((r as { data: { similarExisting: string[] } }).data.similarExisting).toHaveLength(5);
  });

  it('has no similar dishes when nothing resembles it', async () => {
    const r = await runTool('propose_dish', { name: 'Khichdi', part: 'Base' }, ctx());
    expect((r as { data: { similarExisting: string[] } }).data.similarExisting).toEqual([]);
  });

  it('declares part, category, tags as JSON text and frequency, and no dish type or old tag fields', () => {
    const params = TOOL_DECLARATIONS.find((t) => t.name === 'propose_dish')!.parameters as { properties: Record<string, { type: string }>; required: string[] };
    expect(Object.keys(params.properties)).toEqual(['name', 'part', 'category', 'tags', 'frequency', 'links']);
    expect(params.properties.tags.type).toBe('string');
    expect(params.required).toEqual(['name', 'part']);
  });
});

describe('propose_pairing', () => {
  const categories = [{ id: 1, name: 'rice-based', part_id: 1, created_at: '' }];
  const library = [dish(1, 'Sambar'), dish(2, 'Sambar', { part_id: 1 }), dish(3, 'Idli', { part_id: 1 }), dish(4, 'Dosa', { part_id: 1 })];
  const ctx = (over: Over = {}) => ctxCapped({ library, categories, ...over });

  it('pairs an existing dish with bases and base categories, resolved by name or id', async () => {
    const r = await runTool('propose_pairing', { dish: 'sambar', links: [{ part: 'base', dishes: ['IDLI', '4'], categories: ['Rice-Based'], strength: 'usually' }] }, ctx());
    expect(r.ok).toBe(true);
    expect((r as { effect: unknown }).effect).toEqual({
      kind: 'dish-links',
      dishId: 1,
      dishName: 'Sambar',
      links: [
        { mode: 'serve', target: LINK_TARGET.base_dish, values: [3, 4], strength: 'usually' },
        { mode: 'serve', target: LINK_TARGET.base_category, values: [1], strength: 'usually' },
      ],
    });
    const byId = await runTool('propose_pairing', { dish: 1, links: [{ part: 'Base', dishes: ['Idli'] }] }, ctx());
    expect((byId as { effect: { links: unknown } }).effect.links).toEqual([{ mode: 'serve', target: LINK_TARGET.base_dish, values: [3], strength: 'always' }]);
  });

  it('keeps the bases the dish is already served with', async () => {
    const stored = { id: 9, enabled: true, created_at: '', ...linkRule({ id: 1, name: 'Sambar' }, { mode: 'serve', target: LINK_TARGET.base_dish, values: [4], strength: 'sometimes', scope: { meals: ['breakfast'] } }) };
    const r = await runTool('propose_pairing', { dish: 'Sambar', links: [{ part: 'Base', dishes: ['Idli'] }] }, ctx({ rules: [stored] }));
    expect((r as { effect: { links: unknown } }).effect.links).toEqual([
      { mode: 'serve', target: LINK_TARGET.base_dish, values: [4, 3], strength: 'sometimes', scope: { meals: ['breakfast'] } },
    ]);
    expect((r as { data: { alreadyServedWith: string[] } }).data.alreadyServedWith).toEqual(['Dosa']);
  });

  it('replaces a switched-off link instead of keeping its bases', async () => {
    const stored = { id: 9, enabled: false, created_at: '', ...linkRule({ id: 1, name: 'Sambar' }, { mode: 'serve', target: LINK_TARGET.base_dish, values: [4], strength: 'sometimes', scope: { meals: ['breakfast'] } }) };
    const r = await runTool('propose_pairing', { dish: 'Sambar', links: [{ part: 'Base', dishes: ['Idli'] }] }, ctx({ rules: [stored] }));
    expect((r as { effect: { links: unknown } }).effect.links).toEqual([{ mode: 'serve', target: LINK_TARGET.base_dish, values: [3], strength: 'always' }]);
    const data = (r as { data: Record<string, unknown> }).data;
    expect(data.alreadyServedWith).toBeUndefined();
    expect(data.replacesSwitchedOffLink).toBe(true);
  });

  it('refuses a second curry always served with the same base, but accepts a softer one', async () => {
    const lib = [dish(1, 'Sambar'), dish(5, 'Rasam'), dish(3, 'Idli', { part_id: 1 })];
    const sambarIdli = { id: 9, enabled: true, created_at: '', ...linkRule({ id: 1, name: 'Sambar' }, { mode: 'serve', target: LINK_TARGET.base_dish, values: [3], strength: 'always' }) };
    const message = 'Sambar is already always served with Idli, and a meal holds one curry.';
    const c = () => ctxCapped({ library: lib, categories, rules: [sambarIdli] });
    expect(await runTool('propose_pairing', { dish: 'Rasam', links: [{ part: 'Base', dishes: ['Idli'] }] }, c())).toEqual({ ok: false, error: message });
    expect(await runTool('propose_pairing', { dish: 'Rasam', links: [{ part: 'Base', dishes: ['Idli'], strength: 'always' }] }, c())).toEqual({ ok: false, error: message });
    expect((await runTool('propose_pairing', { dish: 'Rasam', links: [{ part: 'Base', dishes: ['Idli'], strength: 'usually' }] }, c())).ok).toBe(true);
    expect(await runTool('propose_dish', { name: 'Kootu', part: 'Curry', links: [{ part: 'Base', dishes: ['Idli'] }] }, c())).toMatchObject({ ok: false, error: expect.stringContaining('is already always served with Idli') });
    expect((await runTool('propose_dish', { name: 'Kootu', part: 'Curry', links: [{ part: 'Base', dishes: ['Idli'], strength: 'usually' }] }, c())).ok).toBe(true);
  });

  it('propose_pairing refuses a pairing clashing with a comes-with link', async () => {
    const lib = [dish(1, 'Sambar'), dish(5, 'Rasam'), dish(3, 'Idli', { part_id: 1 })];
    const comes = { id: 9, enabled: true, created_at: '', ...linkRule({ id: 3, name: 'Idli' }, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [1], strength: 'always' }) };
    const c = () => ctxCapped({ library: lib, categories, rules: [comes] });
    expect(await runTool('propose_pairing', { dish: 'Rasam', links: [{ part: 'Base', dishes: ['Idli'] }] }, c())).toMatchObject({ ok: false, error: expect.stringContaining('Idli always comes with Sambar') });
    expect((await runTool('propose_pairing', { dish: 'Sambar', links: [{ part: 'Base', dishes: ['Idli'] }] }, c())).ok).toBe(true);
  });

  it('checks every base a firmer strength applies to, not only the bases asked for', async () => {
    const lib = [dish(1, 'Sambar'), dish(5, 'Rasam'), dish(3, 'Idli', { part_id: 1 }), dish(4, 'Pongal', { part_id: 1 })];
    const link = (id: number, owner: number, name: string, values: number[], strength: 'always' | 'usually') =>
      ({ id, enabled: true, created_at: '', ...linkRule({ id: owner, name }, { mode: 'serve', target: LINK_TARGET.base_dish, values, strength }) });
    const c = () => ctxCapped({ library: lib, categories, rules: [link(9, 1, 'Sambar', [3], 'always'), link(10, 5, 'Rasam', [3, 4], 'usually')] });
    // Rasam always with Pongal would also make Rasam always served with Idli, beside Sambar.
    const r = await runTool('propose_pairing', { dish: 'Rasam', links: [{ part: 'Base', dishes: ['Pongal'], strength: 'always' }] }, c());
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('Idli') });
    // Asking for nothing firmer keeps the stored strength, which is fine.
    expect((await runTool('propose_pairing', { dish: 'Rasam', links: [{ part: 'Base', dishes: ['Pongal'] }] }, c())).ok).toBe(true);
  });

  it('does not refuse a conflict that is already stored, only what the proposal adds', async () => {
    const lib = [dish(1, 'Sambar'), dish(5, 'Rasam'), dish(3, 'Idli', { part_id: 1 }), dish(4, 'Dosa', { part_id: 1 })];
    const rule = (id: number, owner: number, name: string, values: number[]) =>
      ({ id, enabled: true, created_at: '', ...linkRule({ id: owner, name }, { mode: 'serve', target: LINK_TARGET.base_dish, values, strength: 'always' }) });
    const rules = [rule(9, 1, 'Sambar', [3]), rule(10, 5, 'Rasam', [3])];
    const c = () => ctxCapped({ library: lib, categories, rules });
    expect((await runTool('propose_pairing', { dish: 'Rasam', links: [{ part: 'Base', dishes: ['Idli'] }] }, c())).ok).toBe(true);
    expect((await runTool('propose_pairing', { dish: 'Rasam', links: [{ part: 'Base', dishes: ['Dosa'] }] }, c())).ok).toBe(true);
    const sambarDosa = ctxCapped({ library: lib, categories, rules: [...rules, rule(11, 1, 'Sambar', [4])] });
    expect((await runTool('propose_pairing', { dish: 'Rasam', links: [{ part: 'Base', dishes: ['Dosa'] }] }, sambarDosa)).ok).toBe(false);
  });

  it('links only a dish named exactly or by id, and says which dish it linked', async () => {
    const lib = [dish(1, 'Sambar'), dish(6, 'Lemon Rice', { part_id: 1 })];
    const r = await runTool('propose_pairing', { dish: 'Sambar', links: [{ part: 'Base', dishes: ['Rice'] }] }, ctxCapped({ library: lib, categories }));
    expect(r).toEqual({ ok: false, error: 'no base named exactly "Rice". Close matches: Lemon Rice. Call again with the exact name or id.' });
    const exact = await runTool('propose_pairing', { dish: 'Sambar', links: [{ part: 'Base', dishes: ['lemon rice'] }] }, ctxCapped({ library: lib, categories }));
    expect((exact as { data: { servedWith: string[] } }).data.servedWith).toEqual(['Lemon Rice']);
    expect((exact as { effect: { links: unknown } }).effect.links).toEqual([{ mode: 'serve', target: LINK_TARGET.base_dish, values: [6], strength: 'always' }]);
  });

  it('takes an exact base name as that base, not a side that contains it', async () => {
    const r = await runTool('propose_pairing', { dish: 'idli', links: [{ part: 'Base', dishes: ['Dosa'] }] }, ctx({ library: [...library, dish(5, 'Idli podi', { part_id: 4 })] }));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain('a base cannot be served with bases');
  });

  it('rejects bases, unknown names and a pairing with nothing to pair', async () => {
    const base = await runTool('propose_pairing', { dish: 'Idli', links: [{ part: 'Base', dishes: ['Dosa'] }] }, ctx());
    expect(base.ok).toBe(false);
    expect((base as { error: string }).error).toContain('a base cannot be served with bases');
    const unknownDish = await runTool('propose_pairing', { dish: 'Pesarattu', links: [{ part: 'Base', dishes: ['Idli'] }] }, ctx());
    expect((unknownDish as { error: string }).error).toContain('no dish named "Pesarattu"');
    const unknownBase = await runTool('propose_pairing', { dish: 'Sambar', links: [{ part: 'Base', dishes: ['Pesarattu'] }] }, ctx());
    expect((unknownBase as { error: string }).error).toContain('no base named "Pesarattu"');
    const unknownCategory = await runTool('propose_pairing', { dish: 'Sambar', links: [{ part: 'Base', categories: ['grainy'] }] }, ctx());
    expect((unknownCategory as { error: string }).error).toContain('no base category named "grainy"');
    expect((await runTool('propose_pairing', { dish: 'Sambar' }, ctx())).ok).toBe(false);
  });
});

describe('comes-with drafts', () => {
  // The curry type soup is a category of the Curry part (2).
  const categories = [{ id: 2, name: 'crunchy', part_id: 4, created_at: '' }, { id: 7, name: 'soup', part_id: 2, created_at: '' }];
  const library = [
    dish(1, 'Idli', { part_id: 1 }),
    dish(2, 'Sambar'),
    dish(3, 'Rasam', { part_id: 4 }),
    dish(4, 'Mutton Curry'),
    dish(5, 'Beans Poriyal', { part_id: 3 }),
    dish(6, 'Cabbage Thoran', { part_id: 3 }),
  ];
  const ctx = (over: Over = {}) => ctxCapped({ library, categories, ...over });
  const effectOf = (r: unknown) => (r as { effect?: unknown }).effect;

  it('propose_pairing drafts two comes-with links on one dish', async () => {
    const r = await runTool('propose_pairing', {
      dish: 'Idli',
      links: [{ part: 'Curry', dishes: ['Sambar'], strength: 'usually' }, { part: 'Extras', categories: ['crunchy'] }],
    }, ctx());
    expect(r.ok).toBe(true);
    expect(effectOf(r)).toEqual({
      kind: 'dish-links', dishId: 1, dishName: 'Idli',
      links: [
        { mode: 'comes', target: LINK_TARGET.curry_dish, values: [2], strength: 'usually' },
        { mode: 'comes', target: LINK_TARGET.extra_category, values: [2], strength: 'always' },
      ],
    });
  });

  it('propose_dish drafts Mutton Curry coming with Rasam', async () => {
    const r = await runTool('propose_dish', { name: 'Mutton Kuzhambu', part: 'Curry', links: [{ part: 'Extras', dishes: ['Rasam'] }] }, ctx());
    expect(r.ok).toBe(true);
    expect((effectOf(r) as { links: unknown }).links).toEqual([{ mode: 'comes', target: LINK_TARGET.extra_dish, values: [3], strength: 'always' }]);
    const named = await runTool('propose_dish', { name: 'Mutton Curry 2', part: 'Curry', links: [{ part: 'Extras', dishes: ['Rasam'] }] }, ctx());
    expect(named.ok).toBe(true);
  });

  it('draws the dish type of each entry from the dishes named, and curry types from their own list', async () => {
    const r = await runTool('propose_pairing', { dish: 'Idli', links: [{ part: 'Subzi', dishes: ['Beans Poriyal'] }, { part: 'Curry', categories: ['soup'] }] }, ctx());
    expect((effectOf(r) as { links: unknown }).links).toEqual([
      { mode: 'comes', target: LINK_TARGET.subzi_dish, values: [5], strength: 'always' },
      { mode: 'comes', target: LINK_TARGET.curry_category, values: [7], strength: 'always' },
    ]);
  });

  it('returns an error for names and targets the dish may not use', async () => {
    const msg = async (name: string, args: object) => {
      const r = await runTool('propose_pairing', { dish: name, ...args }, ctx());
      expect(r.ok).toBe(false);
      return (r as { error: string }).error;
    };
    expect(await msg('Idli', { links: [{ part: 'Curry', dishes: ['Pesarattu'] }] })).toMatch(/Pesarattu/);
    expect(await msg('Idli', { links: [{ part: 'Extras', categories: ['grainy'] }] })).toMatch(/grainy/);
    expect(await msg('Idli', { links: [{ part: 'Curry', categories: ['gravy-ish'] }] })).toMatch(/gravy-ish/);
    // a curry never comes with curries, a subzi never with subzis, and a base is not a side
    expect(await msg('Mutton Curry', { links: [{ part: 'Curry', dishes: ['Sambar'] }] })).toMatch(/curr/);
    expect(await msg('Beans Poriyal', { links: [{ part: 'Subzi', dishes: ['Cabbage Thoran'] }] })).toMatch(/subzi/);
    // a base is never served with bases (a side linking up to a base is its served-with link, which is allowed)
    expect(await msg('Idli', { links: [{ part: 'Base', dishes: ['Idli'] }] })).toMatch(/a base cannot be served with bases/);
    expect(await msg('Idli', { links: [{ part: 'Curry' }] })).toMatch(/links/);
    expect(await msg('Idli', { links: [{ part: 'Mains', dishes: ['Sambar'] }] })).toMatch(/no part named "Mains".*Base, Curry, Subzi, Extras/);
    expect(await msg('Idli', { links: [{ part: 'Curry', dishes: ['Sambar', 'Rasam'] }] })).toMatch(/Rasam/);
  });

  it('refuses a comes-with draft that cannot hold with what is stored', async () => {
    const serve = { id: 9, enabled: true, created_at: '', ...linkRule({ id: 4, name: 'Mutton Curry' }, { mode: 'serve', target: LINK_TARGET.base_dish, values: [1] }) } as RuleRecord;
    const r = await runTool('propose_pairing', { dish: 'Idli', links: [{ part: 'Curry', dishes: ['Sambar'] }] }, ctx({ rules: [serve] }));
    // Idli would bring Sambar and Mutton Curry, two curries in one meal
    expect(r.ok).toBe(false);
    expect((await runTool('propose_pairing', { dish: 'Idli', links: [{ part: 'Curry', dishes: ['Sambar'] }] }, ctx())).ok).toBe(true);
  });

  it('refuses a comes-with draft that clashes with the dish\'s own stored links', async () => {
    const owned = (id: number, owner: { id: number; name: string }, link: DishLink) =>
      ({ id, enabled: true, created_at: '', ...linkRule(owner, link) }) as RuleRecord;
    const idli = { id: 1, name: 'Idli' };
    const rules = [
      owned(20, idli, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [2], strength: 'always' }),
      owned(21, { id: 2, name: 'Sambar' }, { mode: 'comes', target: LINK_TARGET.subzi_dish, values: [5], strength: 'always' }),
    ];
    // Idli always brings Sambar, which always brings Beans Poriyal: no room for Cabbage Thoran.
    const subzi = await runTool('propose_pairing', { dish: 'Idli', links: [{ part: 'Subzi', dishes: ['Cabbage Thoran'] }] }, ctx({ rules }));
    expect(subzi.ok).toBe(false);
    expect((subzi as { error: string }).error).toBe('Sambar always comes with Beans Poriyal, which leaves no room for Cabbage Thoran, and a meal holds one subzi.');
    expect((await runTool('propose_pairing', { dish: 'Idli', links: [{ part: 'Subzi', dishes: ['Beans Poriyal'] }] }, ctx({ rules }))).ok).toBe(true);
    // A second Always curry beside the stored one.
    expect((await runTool('propose_pairing', { dish: 'Idli', links: [{ part: 'Curry', dishes: ['Mutton Curry'] }] }, ctx({ rules }))).ok).toBe(false);
    // A stored clash is not the draft's doing: switched off, the stored link is not in force.
    expect((await runTool('propose_pairing', { dish: 'Idli', links: [{ part: 'Curry', dishes: ['Mutton Curry'] }] }, ctx({ rules: [{ ...rules[0], enabled: false }] }))).ok).toBe(true);
  });

  describe('a base with a conditional comes-with link', () => {
    const lib = [
      dish(10, 'Rice', { part_id: 1 }), dish(11, 'Sambar'), dish(12, 'Papad', { part_id: 4 }), dish(13, 'Beans Poriyal', { part_id: 3 }),
    ];
    const conditional = linkRule({ id: 10, name: 'Rice' }, { mode: 'comes', target: LINK_TARGET.extra_dish, values: [12], strength: 'always', when: { 2: [11] } });
    const stored = { id: 5, name: conditional.name, spec: conditional.spec, enabled: true, created_at: '', owner_component_id: 10 } as RuleRecord;

    it('propose_pairing drafts only the new link and leaves the stored conditional one alone', async () => {
      const r = await runTool('propose_pairing', { dish: 'Rice', links: [{ part: 'Subzi', dishes: ['Beans Poriyal'] }] }, ctxCapped({ library: lib, rules: [stored] }));
      expect(r.ok).toBe(true);
      expect((r as { effect: { links: unknown } }).effect.links).toEqual([{ mode: 'comes', target: LINK_TARGET.subzi_dish, values: [13], strength: 'always' }]);
      expect(stored.spec).toEqual(conditional.spec);
    });

    it('takes no when parameter', () => {
      const comes = (JSON.stringify(TOOL_DECLARATIONS.find((t) => t.name === 'propose_pairing')) ?? '');
      expect(comes).not.toMatch(/"when"/);
    });

    it('explain_plan_slot says Rice comes with Papad when the curry is Sambar', async () => {
      const r = await runTool('explain_plan_slot', { day: 'monday', meal: 'lunch' }, ctxOf({
        library: lib, rules: [stored],
        plan: { slots: [{ day: 'monday', meal_slot: 'lunch', base_id: 10, curry_id: 11, extra_ids: [12] }] },
      }));
      expect((r as { data: { pairedWith: unknown } }).data.pairedWith).toEqual([
        { dish: 'Papad', by: 'Rice', how: 'Rice comes with Papad when the curry is Sambar' },
      ]);
    });
  });

  it('explain_plan_slot says Idiyappam comes with Kerala Stew (Veg)', async () => {
    const lib = [dish(10, 'Idiyappam', { part_id: 1 }), dish(11, 'Kerala Stew (Veg)')];
    const owned = linkRule({ id: 10, name: 'Idiyappam' }, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [11], strength: 'always' });
    const link = { id: 5, name: owned.name, spec: owned.spec, enabled: true, created_at: '', owner_component_id: 10 } as RuleRecord;
    const r = await runTool('explain_plan_slot', { day: 'monday', meal: 'lunch' }, ctxOf({
      library: lib, rules: [link],
      plan: { slots: [{ day: 'monday', meal_slot: 'lunch', base_id: 10, curry_id: 11, extra_ids: [] }] },
    }));
    expect((r as { data: { pairedWith: unknown } }).data.pairedWith).toEqual([
      { dish: 'Kerala Stew (Veg)', by: 'Idiyappam', how: 'Idiyappam comes with Kerala Stew (Veg)' },
    ]);
  });

  it('keeps the comes_with template out of the rule templates', () => {
    expect(HAND_TEMPLATE_IDS).not.toContain('comes_with');
  });

  it('declares one links parameter by part on both draft tools, and no served-with or comes-with parameters', () => {
    for (const name of ['propose_dish', 'propose_pairing']) {
      const params = (TOOL_DECLARATIONS.find((t) => t.name === name)!.parameters as { properties: Record<string, unknown> }).properties;
      expect(Object.keys(params)).toContain('links');
      for (const gone of ['served_with_bases', 'served_with_base_categories', 'served_with_strength', 'comes_with']) expect(params).not.toHaveProperty(gone);
    }
  });

  it('says in each meal which link brought a side that has both a comes link and a serve link', async () => {
    const lib = [dish(10, 'Rice', { part_id: 1 }), dish(11, 'Mutton Curry'), dish(12, 'Rasam', { part_id: 4 }), dish(13, 'Appam', { part_id: 1 })];
    const comes = linkRule({ id: 11, name: 'Mutton Curry' }, { mode: 'comes', target: LINK_TARGET.extra_dish, values: [12], strength: 'always' });
    const serve = linkRule({ id: 12, name: 'Rasam' }, { mode: 'serve', target: LINK_TARGET.base_dish, values: [10], strength: 'always' });
    const rules = [
      { id: 5, name: comes.name, spec: comes.spec, enabled: true, created_at: '', owner_component_id: 11 },
      { id: 6, name: serve.name, spec: serve.spec, enabled: true, created_at: '', owner_component_id: 12 },
    ] as RuleRecord[];
    const plan: WeeklyPlan = { slots: [
      { day: 'monday', meal_slot: 'lunch', base_id: 13, curry_id: 11, extra_ids: [12] },
      { day: 'tuesday', meal_slot: 'lunch', base_id: 10, extra_ids: [12] },
    ] };
    const how = async (day: string) => ((await runTool('explain_plan_slot', { day, meal: 'lunch' }, ctxOf({ library: lib, rules, plan }))) as { data: { pairedWith: { how: string }[] } }).data.pairedWith.map((p) => p.how);
    expect(await how('monday')).toEqual(['Mutton Curry comes with Rasam']);
    expect(await how('tuesday')).toEqual(['Rasam is served with Rice']);
  });

  it('propose_pairing appends a comes link beside a stored one instead of merging into it', async () => {
    const lib = [dish(1, 'Idli', { part_id: 1 }), dish(2, 'Sambar'), dish(3, 'Rasam', { part_id: 4 })];
    const stored = { id: 9, enabled: true, created_at: '', ...linkRule({ id: 1, name: 'Idli' }, { mode: 'comes', target: LINK_TARGET.curry_dish, values: [2], strength: 'always' }) } as RuleRecord;
    const r = await runTool('propose_pairing', { dish: 'Idli', links: [{ part: 'Extras', dishes: ['Rasam'] }] }, ctxOf({ library: lib, categories, rules: [stored] }));
    expect(effectOf(r)).toEqual({
      kind: 'dish-links', dishId: 1, dishName: 'Idli',
      links: [{ mode: 'comes', target: LINK_TARGET.extra_dish, values: [3], strength: 'always' }],
    });
  });
});

describe('links by part on Main, Side and Dessert', () => {
  // Main 1, Side 2, Dessert 3: no converted parts, so only a cap rule makes a part hold one dish.
  const parts = [
    { id: 1, name: 'Main', position: 0, varied: true, created_at: '' },
    { id: 2, name: 'Side', position: 1, varied: true, created_at: '' },
    { id: 3, name: 'Dessert', position: 2, varied: true, created_at: '' },
  ];
  const library = [
    dish(1, 'Biryani', { part_id: 1 }),
    dish(2, 'Raita', { part_id: 2 }),
    dish(3, 'Salan', { part_id: 2 }),
    dish(4, 'Kheer', { part_id: 3 }),
  ];
  const sideCap = { id: 50, name: 'At most one Side per meal', enabled: true, created_at: '', spec: { template: 'limit', params: { match: is('part', 2), per: 'meal', max: 1, strength: 'must' } } } as RuleRecord;
  const categories = [{ id: 30, name: 'Sweets', part_id: 3, created_at: '' }, { id: 31, name: 'Breads', part_id: 1, created_at: '' }];
  const tagGroups: TagGroupRecord[] = [
    { id: 5, name: 'Spice level', position: 0, multiple: false, values: [{ id: 1, name: 'Mild' }, { id: 2, name: 'Hot' }], created_at: '' },
    { id: 6, name: 'Diet', position: 1, multiple: true, values: [{ id: 1, name: 'Veg' }, { id: 2, name: 'Vegan' }], created_at: '' },
  ];
  const ctx = (rules: RuleRecord[] = [], over: Partial<AssistantData> = {}): ToolContext =>
    ({ data: { library, categories, rules, parts, tagGroups, ...over }, compare: async () => { throw new Error('unused'); } });
  const effectOf = (r: unknown) => (r as { effect?: unknown }).effect;
  const own = (owner: { id: number; name: string }, link: DishLink, id: number) => ({ id, enabled: true, created_at: '', ...buildLink(owner, link, parts) }) as RuleRecord;

  it('stores "Raita comes with Biryani" from Raita as served with Biryani', async () => {
    const r = await runTool('propose_pairing', { dish: 'Raita', links: [{ part: 'Main', dishes: ['Biryani'] }] }, ctx());
    expect(effectOf(r)).toEqual({ kind: 'dish-links', dishId: 2, dishName: 'Raita', links: [{ mode: 'serve', target: { part: 1, kind: 'dish' }, values: [1], strength: 'always' }] });
  });

  it('stores "Biryani comes with Raita and Salan" as two comes links', async () => {
    const r = await runTool('propose_pairing', { dish: 'Biryani', links: [{ part: 'Side', dishes: ['Raita'] }, { part: 'side', dishes: ['Salan'] }] }, ctx());
    expect(effectOf(r)).toEqual({
      kind: 'dish-links', dishId: 1, dishName: 'Biryani',
      links: [
        { mode: 'comes', target: { part: 2, kind: 'dish' }, values: [2], strength: 'always' },
        { mode: 'comes', target: { part: 2, kind: 'dish' }, values: [3], strength: 'always' },
      ],
    });
  });

  it('lets a dish bring a sibling of a part nothing caps, and refuses one of a capped part', async () => {
    expect(effectOf(await runTool('propose_pairing', { dish: 'Raita', links: [{ part: 'Side', dishes: ['Salan'] }] }, ctx()))).toMatchObject({
      links: [{ mode: 'comes', target: { part: 2, kind: 'dish' }, values: [3], strength: 'always' }],
    });
    expect(await runTool('propose_pairing', { dish: 'Raita', links: [{ part: 'Side', dishes: ['Salan'] }] }, ctx([sideCap]))).toEqual({
      ok: false, error: 'a meal holds one side, so a side does not come with sides',
    });
  });

  it('propose_dish drafts a dessert with its category and tags by name, as ids', async () => {
    const r = await runTool('propose_dish', { name: ' Gulab Jamun ', part: 'dessert', category: 'sweets', tags: { 'Spice level': ['Mild'], diet: ['Veg', 'vegan'] }, frequency: 'rare' }, ctx());
    expect(r.ok).toBe(true);
    expect(effectOf(r)).toEqual({
      kind: 'dish-draft',
      draft: { name: 'Gulab Jamun', part_id: 3, category_id: 30, tags: { 5: [1], 6: [1, 2] }, frequency: 'rare' },
    });
  });

  it('propose_dish takes tags as JSON text, as declared', async () => {
    const r = await runTool('propose_dish', { name: 'Kulfi', part: 'Dessert', tags: '{"Spice level": ["Mild"]}' }, ctx());
    expect((effectOf(r) as { draft: unknown }).draft).toEqual({ name: 'Kulfi', part_id: 3, tags: { 5: [1] } });
  });

  it('propose_dish refuses an unknown part, listing the parts', async () => {
    expect(await runTool('propose_dish', { name: 'Kulfi', part: 'Pudding' }, ctx())).toEqual({ ok: false, error: 'no part named "Pudding". Parts: Main, Side, Dessert' });
  });

  it('propose_dish takes a category of the dish\'s own part only, listing them', async () => {
    const r = await runTool('propose_dish', { name: 'Kulfi', part: 'Dessert', category: 'Breads' }, ctx());
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain('Sweets');
    expect((r as { error: string }).error).not.toContain('Breads.');
  });

  it('propose_dish refuses unknown tag groups and values, and two values of a single-value group, listing the valid names', async () => {
    const error = async (tags: object) => ((await runTool('propose_dish', { name: 'Kulfi', part: 'Dessert', tags }, ctx())) as { error: string }).error;
    expect(await error({ Sweetness: ['High'] })).toMatch(/no tag group named "Sweetness".*Spice level, Diet/);
    expect(await error({ 'Spice level': ['Fiery'] })).toMatch(/"Fiery".*Mild, Hot/);
    expect(await error({ 'Spice level': ['Mild', 'Hot'] })).toMatch(/Spice level takes one value/);
  });

  it('propose_dish checks duplicates by part and name', async () => {
    expect(await runTool('propose_dish', { name: 'kheer', part: 'Dessert' }, ctx())).toEqual({ ok: false, error: expect.stringContaining('already in the library: Kheer') });
    expect((await runTool('propose_dish', { name: 'Kheer', part: 'Side' }, ctx())).ok).toBe(true);
  });

  it('propose_dish links a dish of a part no type holds', async () => {
    const r = await runTool('propose_dish', { name: 'Kulfi', part: 'Dessert', links: [{ part: 'Main', dishes: ['Biryani'] }] }, ctx());
    expect((effectOf(r) as { links: unknown }).links).toEqual([{ mode: 'serve', target: { part: 1, kind: 'dish' }, values: [1], strength: 'always' }]);
  });

  it('search_dishes names each dish\'s part', async () => {
    const r = await runTool('search_dishes', { query: 'kheer' }, ctx());
    expect(r).toEqual({ ok: true, data: { dishes: [{ id: 4, name: 'Kheer', part: 'Dessert' }] } });
  });

  it('slotDishes lists every part of a meal in part order, Dessert included', () => {
    const slot: PlanSlot = { day: 'monday', meal_slot: 'lunch', parts: { 3: [4, 55], 1: [1], 2: [2, 3] } };
    const dishes = slotDishes(slot, ctx().data);
    expect(dishes).toEqual({ Main: ['Biryani'], Side: ['Raita', 'Salan'], Dessert: ['Kheer', '#55 (deleted)'] });
    expect(Object.keys(dishes!)).toEqual(['Main', 'Side', 'Dessert']);
  });

  it('refuses to link a dish that has no part', async () => {
    const data = { library: [...library, dish(5, 'Papad', { part_id: 4 })], categories: [], rules: [], parts, tagGroups };
    const r = await runTool('propose_pairing', { dish: 'Papad', links: [{ part: 'Main', dishes: ['Biryani'] }] }, { data, compare: async () => { throw new Error('unused'); } });
    expect(r).toEqual({ ok: false, error: 'Papad has no part, so it cannot be linked yet' });
  });

  it('refuses a main served with mains', async () => {
    expect(await runTool('propose_pairing', { dish: 'Biryani', links: [{ part: 'Main', dishes: ['Biryani'] }] }, ctx())).toEqual({
      ok: false, error: 'a main cannot be served with mains; link the dish that goes with it instead',
    });
  });

  it('refuses a clash with the link warnings\' message', async () => {
    const raita = own({ id: 1, name: 'Biryani' }, { mode: 'comes', target: { part: 2, kind: 'dish' }, values: [2], strength: 'always' }, 60);
    const r = await runTool('propose_pairing', { dish: 'Biryani', links: [{ part: 'Side', dishes: ['Salan'] }] }, ctx([sideCap, raita]));
    expect(r).toEqual({ ok: false, error: 'Biryani already always comes with Raita, and a meal holds one side.' });
    // Without the cap a meal holds both.
    expect((await runTool('propose_pairing', { dish: 'Biryani', links: [{ part: 'Side', dishes: ['Salan'] }] }, ctx([raita]))).ok).toBe(true);
  });
});

describe('a week by part, with a Dessert part and two curries', () => {
  // The converted parts (1 to 4) and Dessert (5); no cap rule, so a meal may hold two curries.
  const parts = [...TEST_PART_RECORDS, { id: 5, name: 'Dessert', position: 4, varied: true, created_at: '' }];
  const library = [
    dish(1, 'Rice', { part_id: 1 }), dish(2, 'Sambar'), dish(3, 'Rasam'),
    dish(4, 'Kheer', { part_id: 5 }), dish(6, 'Payasam', { part_id: 5 }),
  ];
  const plan: PartWeek = { slots: [{ day: 'monday', meal_slot: 'lunch', parts: { 5: [4], 1: [1], 2: [2, 3] } }] };
  const ctx = (rules: RuleRecord[] = []): ToolContext =>
    ({ data: { library: withParts({ library, categories: [], rules: [] }).library, categories: [], rules, parts, tagGroups: TEST_TAG_GROUPS, plan }, compare: async () => { throw new Error('unused'); } });
  type Slot = { dishes: unknown; whyNot: { part: string; note: string; blockedBy: { ruleId?: number }[] } };

  it('get_plan lists every dish of a meal, part by part in part order', async () => {
    const week = await runTool('get_plan', {}, ctx());
    expect((week as { data: unknown }).data).toEqual({ days: [{ day: 'monday', lunch: ['Rice', 'Sambar', 'Rasam', 'Kheer'] }] });
  });

  it('explain_plan_slot names the dishes of every part, and asks why not of a dessert', async () => {
    const slot = (await runTool('explain_plan_slot', { day: 'monday', meal: 'lunch', dish: 'Kheer' }, ctx())) as { data: Slot };
    expect(slot.data.dishes).toEqual({ Base: ['Rice'], Curry: ['Sambar', 'Rasam'], Dessert: ['Kheer'] });
    expect(slot.data.whyNot).toMatchObject({ part: 'Dessert', note: 'Kheer is already in this slot.' });
    const other = (await runTool('explain_plan_slot', { day: 'monday', meal: 'lunch', dish: 'Payasam' }, ctx())) as { data: Slot };
    expect(other.data.whyNot).toMatchObject({ part: 'Dessert', blockedBy: [], note: 'No rule blocks Payasam here; the planner chose other dishes this time.' });
  });

  it('explain_plan_slot reports the rule a dessert would break beside the one there', async () => {
    const oneDessert = { id: 50, name: 'At most one Dessert per meal', enabled: true, created_at: '', spec: { template: 'limit', params: { match: is('part', 5), per: 'meal', max: 1, strength: 'must' } } } as RuleRecord;
    const noPayasam: RuleRecord = { id: 51, name: 'No payasam on Monday', enabled: true, created_at: '', spec: { template: 'exclude', params: { match: is('id', 6), scope: { days: ['monday'] }, strength: 'must' } } as RuleRecord['spec'] };
    // Capped, Payasam takes Kheer's place, so only its own rule blocks it.
    const capped = (await runTool('explain_plan_slot', { day: 'monday', meal: 'lunch', dish: 'Payasam' }, ctx([oneDessert, noPayasam]))) as { data: Slot };
    expect(capped.data.whyNot.blockedBy.map((p) => p.ruleId)).toEqual([51]);
    // Uncapped, it is added beside Kheer.
    const added = (await runTool('explain_plan_slot', { day: 'monday', meal: 'lunch', dish: 'Payasam' }, ctx([noPayasam]))) as { data: Slot };
    expect(added.data.whyNot.blockedBy.map((p) => p.ruleId)).toEqual([51]);
  });
});

describe('skipped meals', () => {
  const library = [dish(1, 'Pulao', { part_id: 1 })];
  const skipRule = { id: 2, name: 'No breakfast', enabled: true, created_at: '', spec: { template: 'skip_meal', params: { scope: { meals: ['breakfast'] } } } } as RuleRecord;
  const parts = { 1: [], 2: [], 3: [], 4: [] };
  const plan: PartWeek = { slots: [
    { day: 'monday', meal_slot: 'breakfast', parts, skipped: true, skippedBy: 2 },
    { day: 'tuesday', meal_slot: 'breakfast', parts: { ...parts, 1: [1] } },
    { day: 'wednesday', meal_slot: 'breakfast', parts: { ...parts, 1: [1] }, unskipped: true },
  ] };
  const ctx = () => ctxOf({ library, rules: [skipRule], plan });

  it('read as skipped, not as empty', async () => {
    expect(await runTool('get_plan', {}, ctx())).toMatchObject({ data: { days: [{ day: 'monday', breakfast: 'skipped' }, { day: 'tuesday' }, { day: 'wednesday' }] } });
    const r = await runTool('explain_plan_slot', { day: 'monday', meal: 'breakfast', dish: 'Pulao' }, ctx());
    expect(r).toMatchObject({ ok: true, data: { dishes: 'skipped', problems: [], whyNot: { blockedBy: [], note: expect.stringContaining('This meal is skipped') } } });
  });

  it('explain_rule names the meals the plan still holds', async () => {
    const r = await runTool('explain_rule', { id: 2 }, ctx());
    expect(r).toMatchObject({ data: { status: 'active, and the current plan breaks it', brokenAt: [{ day: 'tuesday', meal: 'breakfast' }, { day: 'wednesday', meal: 'breakfast', where: 'The user chose to plan this meal' }] } });
  });
});

it('a leftover reads as one, with the meal it was cooked for, and is not reported as a repeat', async () => {
  const library = [dish(1, 'Pulao', { part_id: 1 }), dish(2, 'Sambar', { part_id: 2 })];
  const once = { id: 3, name: 'No repeats', enabled: true, created_at: '', spec: { template: 'no_repeat', params: { match: is('part', 2), within: 'week' } } } as RuleRecord;
  const parts = { 1: [1], 2: [2], 3: [], 4: [] };
  const plan: PartWeek = { slots: [
    { day: 'tuesday', meal_slot: 'lunch', parts },
    { day: 'tuesday', meal_slot: 'dinner', parts, leftovers: { 2: 'tuesday-lunch' } },
  ] };
  const ctx = ctxOf({ library, rules: [once], plan });
  const SAMBAR = 'Sambar (left over from Tuesday lunch)';
  expect(await runTool('get_plan', {}, ctx)).toMatchObject({ data: { days: [{ day: 'tuesday', lunch: ['Pulao', 'Sambar'], dinner: ['Pulao', SAMBAR] }] } });
  expect(await runTool('explain_plan_slot', { day: 'tuesday', meal: 'dinner' }, ctx)).toMatchObject({ data: { dishes: { Curry: [SAMBAR] }, problems: [] } });
  expect(await runTool('explain_rule', { id: 3 }, ctx)).toMatchObject({ ok: true, data: { status: expect.not.stringContaining('breaks') } });
});
