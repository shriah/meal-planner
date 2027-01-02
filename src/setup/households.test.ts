// The combinations real households choose, planned over the seeded library. Weeks are checked by reading the dishes, not
// the rules, so a rule that means something else than its question fails here.
import { describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { seedIndianLibrary } from '@/test/indian-library';
import { buildShoppingList } from '@/services/shopping-list';
import { saveSetup } from '@/services/setup-db';
import { readLibrary } from '@/services/library-rows';
import { loadPlanningInput } from '@/services/planning';
import { planFromData, type PlanningInput } from '@/services/plan-generation';
import type { Day, Meal } from '@/planner';
import { setupLibrary } from './library';
import { answersFor, SETUP_STEPS, type Answers } from './questions';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

interface Dish { name: string; part: string; category?: string; tags: string[] }
interface MealSeen { day: Day; meal: Meal; dishes: Dish[]; main: Dish }
type Week = MealSeen[];

const dish = (input: PlanningInput, id: number): Dish => {
  const d = input.library.find((x) => x.id === id)!;
  return {
    name: d.name,
    part: input.parts.find((p) => p.id === d.part_id)!.name,
    category: input.categories.find((c) => c.id === d.category_id)?.name,
    tags: input.tagGroups!.flatMap((g) => (d.tags[g.id] ?? []).map((v) => g.values.find((x) => x.id === v)!.name)),
  };
};

/** Answers given by label, as a person taps them. */
async function household(taps: Record<string, string[]>) {
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
  await seedIndianLibrary();
  const lib = setupLibrary(await readLibrary());
  let answers: Answers = answersFor(lib, { diet: ['veg'] });
  for (const step of SETUP_STEPS) {
    for (const q of step.questions) {
      if (!taps[q.id]) continue;
      const choices = q.choices(lib, answers);
      const ids = taps[q.id].map((label) => {
        const c = choices.find((x) => x.label === label);
        if (!c) throw new Error(`"${q.id}" does not offer "${label}": ${choices.map((x) => x.label).join(', ')}`);
        return c.id;
      });
      answers = answersFor(lib, { ...answers, [q.id]: ids });
    }
  }
  await saveSetup(lib, answers);
  const ready = await loadPlanningInput();
  return SEEDS.map((seed) => {
    const outcome = planFromData(ready, { seed });
    const week: Week = outcome.plan.slots.map((s) => {
      const dishes = ready.parts.flatMap((p) => s.parts[p.id] ?? []).map((id) => dish(ready, id));
      return { day: s.day, meal: s.meal_slot, dishes, main: dishes[0] };
    }).filter((m) => m.dishes.length > 0);
    return { seed, week, outcome };
  });
}

const all = (week: Week) => week.flatMap((m) => m.dishes);
const at = (week: Week, meal: Meal) => week.filter((m) => m.meal === meal);
const withTag = (week: Week, ...tags: string[]) => all(week).filter((d) => tags.some((t) => d.tags.includes(t)));
const show = (week: Week) => week.map((m) => `${m.day} ${m.meal}: ${m.dishes.map((d) => d.name).join(' + ')}`).join('\n');

type Run = Awaited<ReturnType<typeof household>>;
/** Every seed keeps every Always rule, skips no rule and finishes in time. */
function expectSound(runs: Run) {
  for (const { seed, outcome, week } of runs) {
    expect(outcome.problems.filter((p) => p.level === 'hard').map((p) => p.message), `seed ${seed}\n${show(week)}`).toEqual([]);
    expect(outcome.ruleIssues, `seed ${seed}`).toEqual([]);
  }
}

const between = (n: number, min: number, max: number) => n >= min && n <= max;
/** `check` holds in every week, or the first week that fails is shown. */
function everyWeek(runs: Run, what: string, check: (week: Week) => boolean) {
  for (const { seed, week } of runs) expect(check(week), `${what}, seed ${seed}\n${show(week)}`).toBe(true);
}
const holds = (m: MealSeen, part: string) => m.dishes.some((d) => d.part === part);
/** Meat, fish or egg. */
const MEAT_OR_EGG = ['non-veg', 'eggetarian'];

describe('households planned from their setup answers', { timeout: 60_000 }, () => {
  it('vegetarian, mostly South Indian, with the starting meals', async () => {
    const runs = await household({ region: ['Mostly South Indian'] });
    expectSound(runs);
    everyWeek(runs, 'no meat, fish or egg', (w) => withTag(w, ...MEAT_OR_EGG).length === 0);
    everyWeek(runs, 'tiffin, then rice, then breads', (w) => at(w, 'breakfast').every((m) => m.main.category === 'other')
      && at(w, 'lunch').every((m) => m.main.category === 'rice-based') && at(w, 'dinner').every((m) => m.main.category === 'bread-based'));
    everyWeek(runs, 'curry and subzi at lunch, curry at dinner', (w) => at(w, 'lunch').every((m) => holds(m, 'Curry') && holds(m, 'Subzi')) && at(w, 'dinner').every((m) => holds(m, 'Curry')));
    everyWeek(runs, 'no curry or subzi at breakfast', (w) => at(w, 'breakfast').every((m) => !holds(m, 'Curry') && !holds(m, 'Subzi')));
    everyWeek(runs, 'a chutney or sambar with idli and dosa, and nothing with what is eaten plain', (w) => at(w, 'breakfast').every((m) =>
      ['Idli', 'Dosa', 'Masala Dosa', 'Uttapam', 'Pongal'].includes(m.main.name) ? m.dishes.some((d) => d.name.endsWith('Chutney') || d.name === 'Sambar') : m.dishes.length === 1));
    expect(runs.some(({ week }) => at(week, 'breakfast').some((m) => m.main.name === 'Idli')), 'idli is planned').toBe(true);
    everyWeek(runs, 'more South Indian than North Indian, but some of it', (w) => withTag(w, 'south-indian').length > withTag(w, 'north-indian').length && withTag(w, 'north-indian').length >= 3);
  });

  it('mostly North Indian, with meat only at the weekend', async () => {
    const runs = await household({ diet: ['Meat or fish too'], proteins: ['Fish', 'Chicken', 'Mutton', 'Egg'], 'veg-days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], 'main-breakfast': ['Breads'], 'with-dinner': ['Curry', 'Subzi'], region: ['Mostly North Indian'] });
    expectSound(runs);
    everyWeek(runs, 'vegetarian on weekdays', (w) => withTag(w.filter((m) => m.day !== 'saturday' && m.day !== 'sunday'), ...MEAT_OR_EGG).length === 0);
    everyWeek(runs, 'meat or fish 2 or 3 times', (w) => between(withTag(w, 'non-veg').length, 2, 3));
    everyWeek(runs, 'more North Indian than South Indian, but some of it', (w) => withTag(w, 'north-indian').length > withTag(w, 'south-indian').length && withTag(w, 'south-indian').length >= 3);
    everyWeek(runs, 'curry and subzi at dinner', (w) => at(w, 'dinner').every((m) => holds(m, 'Curry') && holds(m, 'Subzi')));
  });

  it('a mix, with meat often, fish twice and three vegetarian days', async () => {
    const runs = await household({ diet: ['Meat or fish too'], proteins: ['Fish', 'Chicken', 'Mutton', 'Egg'], 'veg-days': ['Tue', 'Fri', 'Sat'], 'main-dinner': ['Tiffin', 'Breads'], 'meat-often': ['4 or 5 times a week'], 'fish-often': ['At least twice a week'] });
    expectSound(runs);
    everyWeek(runs, 'vegetarian on Tuesday, Friday and Saturday', (w) => withTag(w.filter((m) => ['tuesday', 'friday', 'saturday'].includes(m.day)), ...MEAT_OR_EGG).length === 0);
    everyWeek(runs, 'meat or fish 4 or 5 times', (w) => between(withTag(w, 'non-veg').length, 4, 5));
    everyWeek(runs, 'fish at least twice', (w) => withTag(w, 'fish').length >= 2);
    everyWeek(runs, 'no curry at breakfast', (w) => at(w, 'breakfast').every((m) => !holds(m, 'Curry')));
    everyWeek(runs, 'sambar as the curry or beside the meal, not both', (w) => w.every((m) => new Set(m.dishes.map((d) => d.name)).size === m.dishes.length));
    everyWeek(runs, 'no rice at dinner', (w) => at(w, 'dinner').every((m) => m.main.category !== 'rice-based'));
  });

  it('no breakfast on weekdays and lunch out twice, with meat often', async () => {
    const skip = { skip: ['Breakfast', 'Lunch'], 'skip-breakfast': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], 'skip-lunch': ['Tue', 'Thu'] };
    const runs = await household({ ...skip, diet: ['Meat or fish too'], proteins: ['Fish', 'Chicken', 'Mutton', 'Egg'], 'veg-days': ['Mon'], 'meat-often': ['4 or 5 times a week'], region: ['Mostly South Indian'] });
    // An Always curry and subzi at lunch are asked only of the lunches there are.
    expectSound(runs);
    everyWeek(runs, 'breakfast at the weekend only', (w) => at(w, 'breakfast').map((m) => m.day).join() === 'saturday,sunday');
    everyWeek(runs, 'no lunch on Tuesday and Thursday', (w) => at(w, 'lunch').map((m) => m.day).join() === 'monday,wednesday,friday,saturday,sunday');
    everyWeek(runs, 'every dinner', (w) => at(w, 'dinner').length === 7);
    everyWeek(runs, 'curry and subzi at every lunch left', (w) => at(w, 'lunch').every((m) => holds(m, 'Curry') && holds(m, 'Subzi')));
    everyWeek(runs, 'meat or fish 4 or 5 times', (w) => between(withTag(w, 'non-veg').length, 4, 5));

    // The skipped meals the planner made put nothing on the shopping list.
    const [{ outcome }] = runs;
    const cooked = new Set(outcome.plan.slots.filter((s) => !s.skipped).flatMap((s) => Object.values(s.parts).flat()));
    const dishes = await db.components.toArray();
    const list = buildShoppingList({ plan: outcome.plan, dishes, ingredients: await db.ingredients.toArray(), list: undefined });
    const names = new Set(dishes.filter((d) => cooked.has(d.id)).map((d) => d.name));
    const listed = [...list.sections.flatMap((s) => s.items), ...list.staples].flatMap((i) => i.dishes);
    expect(list.planned).toBe(true);
    expect(listed.filter((n) => !names.has(n))).toEqual([]);
    expect(outcome.plan.slots.filter((s) => s.skipped)).toHaveLength(7);
  });

  it('dinner only', async () => {
    const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const runs = await household({ skip: ['Breakfast', 'Lunch'], 'skip-breakfast': week, 'skip-lunch': week, diet: ['Meat or fish too'], proteins: ['Fish', 'Chicken', 'Mutton', 'Egg'], 'meat-often': ['2 or 3 times a week'], region: ['Mostly North Indian'] });
    expectSound(runs);
    everyWeek(runs, 'seven dinners and nothing else', (w) => w.length === 7 && w.every((m) => m.meal === 'dinner' && holds(m, 'Curry')));
  });

  // Mutton Curry is a weekend dish, so there are two days for it, whatever was asked.
  it.each([['Chicken', ['fish', 'mutton'], 4], ['Fish', ['chicken', 'mutton'], 4], ['Mutton', ['fish', 'chicken'], 2]] as const)('only %s, often', async (protein, others, least) => {
    const runs = await household({ diet: ['Meat or fish too'], proteins: [protein], 'meat-often': ['4 or 5 times a week'] });
    expectSound(runs);
    everyWeek(runs, 'none of the others, nor egg', (w) => withTag(w, ...others, 'eggetarian').length === 0);
    everyWeek(runs, `${protein} at least ${least} times`, (w) => between(withTag(w, protein.toLowerCase()).length, least, 5));
  });

  it('vegetarian with eggs', async () => {
    const runs = await household({ diet: ['Vegetarian with eggs'], 'veg-days': ['Tue'] });
    expectSound(runs);
    everyWeek(runs, 'no meat or fish', (w) => withTag(w, 'non-veg').length === 0);
    everyWeek(runs, 'no egg on Tuesday', (w) => withTag(w.filter((m) => m.day === 'tuesday'), 'eggetarian').length === 0);
    expect(runs.some(({ week }) => withTag(week, 'eggetarian').length > 0), 'eggs are allowed').toBe(true);
  });

  it('no chutneys, which this household never wants, so idli comes with sambar', async () => {
    const runs = await household({ never: ['Coconut Chutney', 'Tomato Chutney'] });
    expectSound(runs);
    everyWeek(runs, 'no chutney', (w) => !all(w).some((d) => d.name.endsWith('Chutney')));
    expect(runs.some(({ week }) => all(week).some((d) => d.name === 'Idli')), 'idli is still planned').toBe(true);
    everyWeek(runs, 'sambar with idli', (w) => w.filter((m) => m.main.name === 'Idli').every((m) => m.dishes.some((d) => d.name === 'Sambar')));
  });

  it('rice at every lunch and dinner, against the meals the library starts with, and dishes never wanted', async () => {
    const runs = await household({ 'main-dinner': ['Rice'], never: ['Baingan Bharta', 'Sambar', 'Rajma'] });
    expectSound(runs);
    everyWeek(runs, 'rice at dinner', (w) => at(w, 'dinner').every((m) => m.main.category === 'rice-based'));
    everyWeek(runs, 'the dishes left out', (w) => !all(w).some((d) => ['Baingan Bharta', 'Sambar', 'Rajma'].includes(d.name)));
  });
});
