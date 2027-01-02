// The weeks people of each cuisine get from their setup answers, read by the dishes in them.
import { describe, expect, it } from 'vitest';
import { CUISINES } from '@/cuisines';
import { NO_LIBRARY } from '@/cuisines/add-cuisines';
import { MEALS, type Meal } from '@/planner';
import type { RuleRecord } from '@/rules';
import { planFromData } from '@/services/plan-generation';
import { setupChanges } from '@/services/setup-db';
import { setupLibrary } from './library';
import { answersFor, askedSteps, type Answers, type SetupLibrary } from './questions';
import { setupRules } from './rules';

const SEEDS = [1, 2, 3, 4];
const OTHERS = CUISINES.filter((c) => c.dishes.length > 0 && c.id !== 'indian').map((c) => c.id);

interface MealSeen { meal: Meal; main: string; category: string; parts: string[]; tags: string[] }

/** The weeks of a household that chose `cuisines` and changed only `answers` from what setup starts with. */
function weeks(cuisines: string[], edited: (lib: SetupLibrary) => Answers) {
  const lib = setupLibrary(NO_LIBRARY, cuisines);
  const { add, remove } = setupChanges(setupRules(lib, answersFor(lib, edited(lib))), lib.rules);
  const rules = [...lib.rules.filter((r) => !remove.includes(r)), ...add.map((r, i): RuleRecord => ({ ...r, id: 1000 + i, enabled: true, created_at: '' }))];
  const input = { library: [...lib.dishes], categories: [...lib.categories], parts: [...lib.parts], tagGroups: [...lib.tagGroups], rules };
  return SEEDS.map((seed) => {
    const { plan, problems, ruleIssues } = planFromData(input, { seed });
    const week = plan.slots.map((s): MealSeen => {
      const dishes = lib.parts.flatMap((p) => s.parts[p.id] ?? []).map((id) => lib.dishes.find((d) => d.id === id)!);
      return {
        meal: s.meal_slot,
        main: dishes[0]?.name,
        category: lib.categories.find((c) => c.id === dishes[0]?.category_id)!.name,
        parts: dishes.map((d) => lib.parts.find((p) => p.id === d.part_id)!.name),
        tags: dishes.flatMap((d) => lib.tagGroups.flatMap((g) => (d.tags[g.id] ?? []).map((v) => `${g.legacy}:${v}`))),
      };
    });
    const shown = `seed ${seed}\n${week.map((m) => `${m.meal}: ${m.main} (${m.parts.join(' + ')})`).join('\n')}`;
    expect(problems.filter((p) => p.level === 'hard').map((p) => p.message), shown).toEqual([]);
    expect(ruleIssues, shown).toEqual([]);
    expect(week, shown).toHaveLength(21);
    expect(week.every((m) => m.main), shown).toBe(true);
    return { week, shown };
  });
}

/** The starting Dietary values that say meat or egg, by place in the old list. */
const [MEAT, EGG] = ['dietary:2', 'dietary:5'];
const INDIAN = ['rice-based', 'bread-based', 'other'];

const proteins = (cuisine: string) =>
  askedSteps(setupLibrary(NO_LIBRARY, [cuisine]), { diet: ['all'] }).flatMap((s) => s.questions).find((q) => q.question.id === 'proteins')!.choices;

describe('a week with one protein, as often as can be asked', { timeout: 60_000 }, () => {
  const ONE = ['indian', ...OTHERS].flatMap((id) => proteins(id).filter((c) => c.label !== 'Egg').map((c) => [id, c.label, c.id] as const));
  it.each(ONE)('%s, only %s', (cuisine, _label, chosen) => {
    for (const { week, shown } of weeks([cuisine], () => ({ diet: ['all'], proteins: [chosen], 'meat-often': ['often'] }))) {
      expect(week.some((m) => m.tags.includes(MEAT)), shown).toBe(true);
      expect(week.some((m) => m.tags.includes(EGG)), shown).toBe(false);
      const value = `protein:${chosen.split(':')[1]}`;
      for (const m of week.filter((x) => x.tags.includes(MEAT))) expect(m.tags, shown).toContain(value);
    }
  });
});

describe('a week from the starting answers', { timeout: 60_000 }, () => {
  it.each(OTHERS.flatMap((id) => (['veg', 'egg', 'all'] as const).map((diet) => [id, diet] as const)))('%s, diet %s', (id, diet) => {
    for (const { week, shown } of weeks([id], () => ({ diet: [diet] }))) {
      const tags = new Set(week.flatMap((m) => m.tags));
      if (diet !== 'all') expect(tags.has(MEAT), shown).toBe(false);
      if (diet === 'veg') expect(tags.has(EGG), shown).toBe(false);
      if (diet === 'all') expect(tags.has(MEAT), shown).toBe(true);
      // A side at dinner, and none where it was not asked for.
      expect(week.every((m) => m.parts.includes('Side') === (m.meal === 'dinner')), shown).toBe(true);
      expect(week.filter((m) => m.meal === 'breakfast').every((m) => m.category === 'Breakfast dishes'), shown).toBe(true);
      // Varied: hardly a main dish more than twice.
      expect(new Set(week.map((m) => m.main)).size, shown).toBeGreaterThanOrEqual(14);
    }
  });

  it.each(OTHERS)('indian and %s: each main dish with its own kind of side', (id) => {
    const runs = weeks(['indian', id], () => ({ diet: ['veg'] }));
    for (const { week, shown } of runs) {
      expect(week.some((m) => m.tags.includes(MEAT) || m.tags.includes(EGG)), shown).toBe(false);
      for (const m of week) {
        const isIndian = INDIAN.includes(m.category);
        expect(m.parts.includes('Curry'), shown).toBe(isIndian && m.meal !== 'breakfast');
        expect(m.parts.includes('Subzi'), shown).toBe(isIndian && m.meal === 'lunch');
        expect(m.parts.includes('Side'), shown).toBe(!isIndian && m.meal === 'dinner');
      }
    }
    // Half and half, more or less, though an Indian meal takes more dishes.
    for (const { week, shown } of runs) {
      const indian = week.filter((m) => INDIAN.includes(m.category)).length;
      expect(indian, shown).toBeGreaterThanOrEqual(6);
      expect(indian, shown).toBeLessThanOrEqual(15);
    }
  });

  it('every cuisine at once, eating everything', () => {
    weeks(['indian', ...OTHERS], () => ({ diet: ['all'] }));
  });
});

describe('a mix that leans one way', { timeout: 60_000 }, () => {
  it.each(['indian', 'italian'])('mostly %s, and some of the other', (region) => {
    const lib = setupLibrary(NO_LIBRARY, ['indian', 'italian']);
    const group = lib.tagGroups.find((g) => g.legacy === 'regional')!;
    const valueOf = (name: string) => group.values.find((v) => v.name === name)!.id;
    for (const { week, shown } of weeks(['indian', 'italian'], () => ({ diet: ['veg'], region: [`${group.id}:${valueOf(region)}`] }))) {
      const count = (name: string) => week.filter((m) => m.tags.includes(`regional:${valueOf(name)}`)).length;
      const other = region === 'indian' ? 'italian' : 'indian';
      expect(count(region), shown).toBeGreaterThanOrEqual(10);
      expect(count(other), shown).toBeGreaterThanOrEqual(2);
    }
  });
});

it('asks for some of each cuisine only in a mix nobody leans in', () => {
  const rules = (cuisines: string[], answers: Answers) => {
    const lib = setupLibrary(NO_LIBRARY, cuisines);
    return setupRules(lib, answersFor(lib, { diet: ['veg'], ...answers })).filter((r) => r.setup_key.startsWith('region')).map((r) => r.name);
  };
  expect(rules(['indian'], {})).toEqual([]);
  expect(rules(['italian'], {})).toEqual([]);
  expect(rules(['indian', 'italian'], {})).toEqual(['Indian main dishes at least 7 times a week', 'Italian main dishes at least 7 times a week']);
  const week = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  expect(rules(['indian', 'italian'], { skip: ['lunch', 'breakfast'], 'skip-lunch': week, 'skip-breakfast': week })).toEqual(['Indian main dishes at least twice a week', 'Italian main dishes at least twice a week']);
});

describe('what is asked', () => {
  const asked = (cuisines: string[], answers: Answers = {}) => {
    const lib = setupLibrary(NO_LIBRARY, cuisines);
    return askedSteps(lib, answersFor(lib, { cuisine: cuisines, ...answers }));
  };
  const labels = (steps: ReturnType<typeof asked>, id: string) => steps.flatMap((s) => s.questions).find((q) => q.question.id === id)?.choices.map((c) => c.label);

  it('is the cuisines and nothing else, until one is chosen', () => {
    expect(asked([]).map((s) => s.step.id)).toEqual(['cuisine']);
    expect(labels(asked([]), 'cuisine')).toEqual(CUISINES.map((c) => c.label));
    expect(asked(['own']).map((s) => s.step.id)).toEqual(['cuisine']);
  });

  it('says nothing Indian to somebody who did not choose it, and everything as before to somebody who did', () => {
    const others = asked(OTHERS, { diet: ['all'] }).slice(1);
    expect(JSON.stringify(others.map((s) => [s.step.title(setupLibrary(NO_LIBRARY, OTHERS)), s.step.note?.(setupLibrary(NO_LIBRARY, OTHERS)), s.questions]))).not.toMatch(/indian|curry|subzi|tiffin/i);
    const indian = asked(['indian']);
    expect(labels(indian, 'main-breakfast')).toEqual(['Rice', 'Breads', 'Tiffin']);
    expect(labels(indian, 'with-lunch')).toEqual(['Curry', 'Subzi']);
    expect(labels(indian, 'region')).toEqual(['A mix of everything', 'Mostly South Indian', 'Mostly North Indian']);
  });

  it('asks which cuisine to lean to only where there are several', () => {
    expect(labels(asked(['italian'], { diet: ['all'] }), 'region')).toBeUndefined();
    expect(labels(asked(['italian', 'mexican'], { diet: ['all'] }), 'region')).toEqual(['A mix of everything', 'Mostly Italian', 'Mostly Mexican']);
    expect(labels(asked(['italian', 'indian'], { diet: ['all'] }), 'region')).toEqual(expect.arrayContaining(['Mostly Indian', 'Mostly South Indian', 'Mostly Italian']));
  });

  it('starts every meal of every cuisine with a category to choose from', () => {
    for (const id of OTHERS) {
      const lib = setupLibrary(NO_LIBRARY, [id]);
      const answers = answersFor(lib, { diet: ['veg'] });
      for (const meal of MEALS) expect(answers[`main-${meal}`]?.length, `${id} ${meal}`).toBeGreaterThan(0);
    }
  });
});
