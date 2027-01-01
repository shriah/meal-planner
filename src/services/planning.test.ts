import { beforeEach, describe, expect, it } from 'vitest';
import { liveQuery } from 'dexie';
import { db } from '@/db/client';
import { seedIndianLibrary } from '@/test/indian-library';
import { is } from '@/planner';
import { linkRule as buildLink } from '@/rules';
import { addRule } from '@/services/food-db';
import { NO_PARTS_MESSAGE, planFromData, slotConflicts } from './plan-generation';
import { generatePlan, loadPlanningInput } from './planning';
import { getParts } from '@/services/parts-db';
import { legacyPartIds } from '@/db/parts';
import { deletePart } from '@/services/parts-edit';
import { deleteTagGroup } from '@/services/tag-groups-db';

/** The stored converted parts' ids, by legacy name. */
const partIds = async () => legacyPartIds(await getParts());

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

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('generatePlan (seeded database, in-thread)', () => {
  it('fills every meal and satisfies every seeded rule', async () => {
    await seedIndianLibrary();
    const outcome = await generatePlan({ seed: 1 });

    expect(outcome.plan.slots).toHaveLength(21);
    expect(outcome.ruleIssues).toEqual([]);
    expect(outcome.problems.filter((p) => p.level === 'hard')).toEqual([]);

    // The seeded meal windows hold: rice-based bases only at lunch.
    const categories = await db.categories.toArray();
    const riceId = categories.find((c) => c.name === 'rice-based')!.id;
    const components = await db.components.toArray();
    const riceBases = new Set(components.filter((c) => c.category_id === riceId).map((c) => c.id));
    const P = await partIds();
    for (const slot of outcome.plan.slots.filter((s) => riceBases.has(s.parts[P.base][0]))) expect(slot.meal_slot).toBe('lunch');
  });

  it('keeps locked choices and plans around them', async () => {
    await seedIndianLibrary();
    const idli = (await db.components.toArray()).find((c) => c.name === 'Idli')!;
    const P = await partIds();
    const outcome = await generatePlan({ seed: 2, pins: { 'friday-breakfast': { [P.base]: [idli.id] } } });
    expect(outcome.plan.slots.find((s) => s.day === 'friday' && s.meal_slot === 'breakfast')?.parts[P.base]).toEqual([idli.id]);
  });
});

describe('planFromData', () => {
  it('locates broken rules by meal, names components, and reports skipped rules', async () => {
    await seedIndianLibrary();
    const components = await db.components.toArray();
    const idli = components.find((c) => c.name === 'Idli')!;
    await addRule({ name: 'No Idli', enabled: true, created_at: '', spec: { template: 'exclude', params: { match: is('id', idli.id) } } });
    await addRule({ name: 'Ghost rule', enabled: true, created_at: '', spec: { template: 'exclude', params: { match: is('id', 4242) } } });

    const outcome = planFromData(await loadPlanningInput(), { seed: 3, pins: { 'monday-breakfast': { [(await partIds()).base]: [idli.id] } } });

    expect(outcome.problems.filter((p) => p.level === 'hard')).toEqual([
      expect.objectContaining({
        day: 'monday', meal: 'breakfast', reason: 'Never include Idli', message: 'Never include Idli — Monday breakfast',
      }),
    ]);
    expect(outcome.ruleIssues).toEqual([
      expect.objectContaining({ name: 'Ghost rule', message: 'refers to component #4242, which no longer exists' }),
    ]);
  });

  it('still plans when a stored rule names slot_part: the rule is skipped and reported', async () => {
    await seedIndianLibrary();
    await addRule({ name: 'Placed rule', enabled: true, created_at: '', spec: { template: 'exclude', params: { match: is('slot_part', 2) } } });

    const outcome = planFromData(await loadPlanningInput(), { seed: 3 });

    expect(outcome.plan.slots).toHaveLength(21);
    expect(outcome.ruleIssues).toEqual([expect.objectContaining({ name: 'Placed rule', message: expect.stringContaining('"slot_part"') })]);
  });

  it('applies the seeded per-meal extras limit, an ordinary rule the user can change', async () => {
    await seedIndianLibrary();
    const P = await partIds();
    const lunchLimit = (await db.rules.toArray()).find((r) => r.name === 'Extras at lunch: at most 3')!;
    await db.rules.update(lunchLimit.id, {
      name: 'Extras at lunch: at most 1',
      spec: { template: 'limit', params: { match: is('componentType', 'extra'), per: 'meal', max: 1, scope: { meals: ['lunch'] }, strength: 'must' } },
    });
    const input = await loadPlanningInput();
    const extras = input.library.filter((c) => c.part_id === P.extra).map((c) => c.id);
    const outcome = planFromData(input, { seed: 4, pins: { 'monday-lunch': { [legacyPartIds(input.parts).extra]: extras.slice(0, 2) } } });
    expect(outcome.problems).toContainEqual(expect.objectContaining({ level: 'hard', day: 'monday', meal: 'lunch', reason: 'Extras: at most 1 per meal at lunch', message: 'Extras: at most 1 per meal at lunch — Monday lunch' }));
  });
});

describe('loadPlanningInput parts', () => {
  it('gives the input the library parts in meal order and every dish as stored', async () => {
    await seedIndianLibrary();

    const input = await loadPlanningInput();
    expect(input.parts.map((p) => p.name)).toEqual(['Base', 'Curry', 'Subzi', 'Extras']);
    expect(input.library).toEqual(await db.components.toArray());
  });

  it('plans a week with only Base and Extras once Curry and Subzi are deleted', async () => {
    await seedIndianLibrary();
    const P = await partIds();
    await db.components.where('part_id').anyOf(P.curry, P.subzi).delete();
    await deletePart(P.curry);
    await deletePart(P.subzi);

    const input = await loadPlanningInput();
    expect(input.parts.map((p) => p.name)).toEqual(['Base', 'Extras']);
    const outcome = planFromData(input, { seed: 1 });
    expect(outcome.plan.slots).toHaveLength(21);
    for (const slot of outcome.plan.slots) {
      expect(Object.keys(slot.parts).map(Number).every((k) => k === P.base || k === P.extra)).toBe(true);
      expect(slot.parts[P.base]).toHaveLength(1);
    }
    expect(outcome.problems.filter((p) => p.level === 'hard')).toEqual([]);
    // The caps on the deleted parts went with the parts (rule cleanup), so nothing is left to name as not applied.
    expect((await db.rules.toArray()).map((r) => r.name)).not.toContain('At most one Curry per meal');
    expect((await db.rules.toArray()).map((r) => r.name)).not.toContain('At most one Subzi per meal');
    expect(outcome.ruleIssues.map((i) => i.name)).not.toContain('At most one Curry per meal');
    expect(outcome.ruleIssues.map((i) => i.name)).not.toContain('At most one Subzi per meal');
  });

  it('a library whose parts were all deleted plans an empty week instead of failing', async () => {
    await seedIndianLibrary();
    await db.components.clear();
    for (const p of await getParts()) await deletePart(p.id);
    // Without parts there is nothing to plan; no error is thrown, and the week says why it is empty.
    const outcome = planFromData(await loadPlanningInput(), { seed: 1 });
    expect(outcome.plan.slots).toHaveLength(21);
    expect(outcome.plan.slots.every((s) => Object.keys(s.parts).length === 0)).toBe(true);
    expect(outcome.problems).toEqual([expect.objectContaining({ level: 'hard', message: NO_PARTS_MESSAGE })]);
  });

  it('a library that lost Curry and every dish is not seeded again on reopen', async () => {
    await seedIndianLibrary();
    const P = await partIds();
    await db.components.clear();
    await deletePart(P.curry);
    const rules = await db.rules.count();
    await seedIndianLibrary();
    expect((await getParts()).map((p) => p.name)).toEqual(['Base', 'Subzi', 'Extras']);
    expect(await db.components.count()).toBe(0);
    expect(await db.rules.count()).toBe(rules);
  });

  it('a library with no parts, tag groups or dishes stays empty: deleted things never come back', async () => {
    await seedIndianLibrary();
    await db.components.clear();
    for (const p of await getParts()) await deletePart(p.id);
    for (const g of await db.tag_groups.toArray()) await deleteTagGroup(g.id);
    await seedIndianLibrary();
    expect(await getParts()).toEqual([]);
    expect(await db.tag_groups.toArray()).toEqual([]);
    expect(await db.components.count()).toBe(0);
  });

  it('a library whose dishes and parts were all deleted gets no starting parts back, and keeps a deleted tag group deleted', async () => {
    await seedIndianLibrary();
    await db.components.clear();
    for (const p of await getParts()) await deletePart(p.id);
    const dietary = (await db.tag_groups.toArray()).find((g) => g.legacy === 'dietary')!;
    await deleteTagGroup(dietary.id);
    await seedIndianLibrary();
    expect(await getParts()).toEqual([]);
    expect((await db.tag_groups.toArray()).map((g) => g.name)).toEqual(['Protein', 'Region', 'Occasion']);
    expect(await db.components.count()).toBe(0);
  });

  it('seedIndianLibrary gives a library that has dishes no parts it lacks', async () => {
    await seedIndianLibrary();
    await db.parts.clear();
    await seedIndianLibrary(); // dishes exist, so nothing is seeded and no part is made
    expect(await db.parts.count()).toBe(0);
  });

  it('runs inside a live query, which refuses writes', async () => {
    await seedIndianLibrary();
    const input = await new Promise<Awaited<ReturnType<typeof loadPlanningInput>>>((resolve, reject) => {
      const sub = liveQuery(() => loadPlanningInput()).subscribe({
        next: (v) => { sub.unsubscribe(); resolve(v); },
        error: reject,
      });
    });
    expect(input.parts).toHaveLength(4);
  });
});

describe('sides', () => {
  /** The starting library without its own links, such as Idli and its chutneys. */
  const seedWithoutLinks = async () => {
    await seedIndianLibrary();
    await db.rules.filter((r) => r.spec.template === 'comes_with').delete();
  };

  it('leaves curries, subzis and extras out unless a rule asks for them', async () => {
    await seedWithoutLinks();
    const P = await partIds();
    for (const seed of [1, 2]) {
      const { plan } = await generatePlan({ seed });
      expect(plan.slots.filter((s) => s.parts[P.curry].length || s.parts[P.subzi].length || s.parts[P.extra].length)).toEqual([]);
    }
  });

  it('adds the sides a rule asks for, and only those', async () => {
    await seedWithoutLinks();
    const library = await db.components.toArray();
    const dosa = library.find((c) => c.name === 'Dosa')!;
    const sambar = library.find((c) => c.name === 'Sambar')!;
    await addRule({ name: 'Sambar with Dosa', enabled: true, created_at: '', spec: { template: 'require_with', params: { when: is('id', dosa.id), components: [sambar.id], strength: 'must' } } });

    const P = await partIds();
    const { plan } = await generatePlan({ seed: 1, pins: { 'monday-breakfast': { [P.base]: [dosa.id] } } });
    for (const slot of plan.slots) {
      if (slot.parts[P.base][0] === dosa.id) expect(slot.parts[P.curry]).toEqual([sambar.id]);
      else expect(slot.parts[P.curry]).toEqual([]);
      expect(slot.parts[P.subzi]).toEqual([]);
      expect(slot.parts[P.extra]).toEqual([]);
    }
  });
});

describe('served with', () => {
  it('adds a dish to every meal whose base it is served with', async () => {
    await seedIndianLibrary();
    const library = await db.components.toArray();
    const dosa = library.find((c) => c.name === 'Dosa')!;
    const sambar = library.find((c) => c.name === 'Sambar')!;
    await db.rules.add({ ...await linkRule(sambar, { mode: 'serve', target: LINK_TARGET.base_dish, values: [dosa.id] }), enabled: true, created_at: '' });

    const P = await partIds();
    const { plan } = await generatePlan({ seed: 1, pins: { 'monday-breakfast': { [P.base]: [dosa.id] } } });
    const dosaMeals = plan.slots.filter((s) => s.parts[P.base][0] === dosa.id);
    expect(dosaMeals.length).toBeGreaterThan(0);
    for (const slot of dosaMeals) expect(slot.parts[P.curry]).toEqual([sambar.id]);
  });
});

describe('links to specific dishes', () => {
  it('plans a curry only with the chosen bases and never with the chosen extra', async () => {
    await seedIndianLibrary();
    const input = await loadPlanningInput();
    const P = legacyPartIds(input.parts);
    const byType = (t: keyof typeof P) => input.library.filter((c) => c.part_id === P[t]);
    const curry = byType('curry')[0];
    const [onlyBase] = byType('base');
    const [avoided] = byType('extra');
    const now = new Date().toISOString();
    for (const rule of [await linkRule(curry, { mode: 'with', target: LINK_TARGET.base_dish, values: [onlyBase.id] }), await linkRule(curry, { mode: 'never', target: LINK_TARGET.extra_dish, values: [avoided.id] })]) {
      await db.rules.add({ ...rule, enabled: true, created_at: now });
    }
    // Sides are left out unless a rule asks for them, so ask for this curry wherever it fits.
    await addRule({ name: 'This curry when it fits', enabled: true, created_at: now, spec: { template: 'require', params: { match: is('id', curry.id), strength: 'prefer' } } });

    let seen = 0;
    for (const seed of [1, 2, 3]) {
      const { plan, problems } = await generatePlan({ seed });
      expect(problems.filter((p) => p.level === 'hard')).toEqual([]);
      const withCurry = plan.slots.filter((s) => s.parts[P.curry].includes(curry.id));
      seen += withCurry.length;
      for (const slot of withCurry) {
        expect(slot.parts[P.base]).toEqual([onlyBase.id]);
        expect(slot.parts[P.extra]).not.toContain(avoided.id);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('slotConflicts', () => {
  it('reports the rules a choice would break in one slot, leaving choices that fit out', async () => {
    await seedIndianLibrary();
    const input = await loadPlanningInput();
    const { plan } = planFromData(input, { seed: 1 });
    const byName = (name: string) => input.library.find((c) => c.name === name)!.id;
    const riceId = input.categories.find((c) => c.name === 'rice-based')!.id;
    const P = legacyPartIds(input.parts);
    const riceLunch = plan.slots.find((s) => s.meal_slot === 'lunch'
      && input.library.find((c) => c.id === s.parts[P.base][0])?.category_id === riceId)!;

    const conflicts = slotConflicts(input, plan, riceLunch.day, 'lunch', P.curry, [byName('Sambar'), byName('Chole'), byName('Rasam')], riceLunch.parts[P.curry][0]);

    expect([...conflicts.keys()]).toEqual([byName('Chole'), byName('Rasam')]);
    expect(conflicts.get(byName('Chole'))).toEqual([
      expect.objectContaining({ level: 'hard', day: riceLunch.day, meal: 'lunch', reason: expect.stringMatching(/^Chole only with .*bases$/) }),
    ]);
  });

  it('explains problems in words: no counting jargon, categories by name, built-ins by label', async () => {
    await seedIndianLibrary();
    const input = await loadPlanningInput();
    const { plan } = planFromData(input, { seed: 1 });
    const chole = input.library.find((c) => c.name === 'Chole')!.id;
    const P = legacyPartIds(input.parts);
    const riceLunch = plan.slots.find((s) => s.meal_slot === 'lunch' && input.library.find((c) => c.id === s.parts[P.base][0])?.category_id === input.categories.find((c) => c.name === 'rice-based')!.id)!;
    const reasons = slotConflicts(input, plan, riceLunch.day, 'lunch', P.curry, [chole], riceLunch.parts[P.curry][0]).get(chole)!.map((p) => p.reason);
    expect(reasons).toEqual(['Chole only with bread-based bases']);

    const broken = planFromData(input, { seed: 2, pins: { 'monday-lunch': { [P.curry]: [input.library.filter((c) => c.part_id === P.curry)[0].id], [P.subzi]: [input.library.find((c) => c.part_id === P.base)!.id] } } });
    const builtin = broken.problems.find((p) => p.reason === 'Component used in the wrong role');
    expect(builtin?.message).toContain('has 1, must be at most 0');
    for (const p of broken.problems.filter((p) => p.ruleId !== undefined)) expect(p.message, p.reason).not.toMatch(/must be|should be|has \d/);
  });
});
