// What the answers of guided setup become: ordinary rules through the existing templates, one maker per kind of answer.
import { listWords as list } from '@/lib/list-words';
import { DAYS, MEALS, all, any, is, oneOf, type Matcher, type Meal } from '@/planner';
import { describeSpec, RuleSpecSchema, singularNoun, validateDraft, type RuleSpec, type RuleSpecInput } from '@/rules';
import { mealSetupKey } from './keys';
import {
  allowedDishes, categoryLabel, cuisineTags, dietWithout, FISH_OFTEN, fishTag, hasTag, keptFrom, leftOutProteins, mainCategories, mainQuestion, mealsAWeek, MEAT_OFTEN, meatDays, meatTag, neverDishes, NO_REGION, SETUP_STEPS, sidesQuestion, skippedDays, vegDayWithout,
  type Answers, type HowOften, type SetupLibrary,
} from './questions';

/** A rule setup wants stored. `setup_key` says which answer it is; its first word is the maker's id. */
export interface SetupRule {
  setup_key: string;
  name: string;
  spec: RuleSpec;
}

interface Draft { key: string; name: string; spec: RuleSpecInput }

interface RuleMaker {
  /** The first word of every key it makes (`meals:12`). */
  id: string;
  /** The step whose answers it reads first: skipping that step leaves its rules as they are. */
  step: string;
  make(lib: SetupLibrary, answers: Answers): Draft[];
}

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const tagged = (tags: readonly string[]): Matcher => (tags.length === 1 ? is('tags', tags[0]) : { field: 'tags', op: 'hasAny', value: [...tags] });

/** The share of a week's dishes a "mostly" region asks for: a clear lean that leaves room for others. */
export const REGION_SHARE = 0.6;

/** The share of a meal's main categories a side may go with. */
function shareWith(lib: SetupLibrary, answers: Answers, meal: Meal, partId: number): number {
  const chosen = answers[mainQuestion(meal)] ?? [];
  const mains = mainCategories(lib).filter((c) => chosen.length === 0 || chosen.includes(String(c.id)));
  const apart = keptFrom(lib, partId);
  return mains.length ? mains.filter((c) => !apart.has(c.id)).length / mains.length : 1;
}

/** How much of an even share of the week's meals each of several cuisines gets at least, when none was preferred. */
const EVEN_SHARE = 0.7;

/**
 * Without these a week drifts to the cuisine whose meals are one dish: a curry and a subzi cost the plan more than a pasta.
 * Preferred, like the lean.
 */
function eachCuisine(lib: SetupLibrary, answers: Answers): Draft[] {
  const cuisines = cuisineTags(lib, answers);
  const meals = MEALS.reduce((n, meal) => n + mealsAWeek(answers, meal), 0);
  const min = Math.floor((meals / cuisines.length) * EVEN_SHARE);
  if (cuisines.length < 2 || min < 1) return [];
  return cuisines.map(({ tag, label }) => ({
    key: `region:${tag}`,
    name: `${label} main dishes ${oftenText(min, undefined)}`,
    spec: { template: 'limit', params: { match: all(is('part', lib.parts[0].id), is('tags', tag)), per: 'week', min, strength: 'prefer' } },
  }));
}

/** How many varied dishes the answers ask for in a week: each meal's main dish and the sides it comes with. */
const dishesAWeek = (lib: SetupLibrary, answers: Answers): number => MEALS.reduce(
  (n, meal) => n + mealsAWeek(answers, meal) * (1 + (answers[sidesQuestion(meal)] ?? []).reduce((sides, id) => sides + shareWith(lib, answers, meal, Number(id)), 0)), 0);

/** "once a week", "2 to 3 times a week", "at least twice a week". */
function oftenText(min: number | undefined, max: number | undefined): string {
  const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
  if (min !== undefined && max !== undefined) return min === max ? `${times(min)} a week` : `${min} to ${max} times a week`;
  return min !== undefined ? `at least ${times(min)} a week` : `at most ${times(max ?? 0)} a week`;
}

/** A weekly count over `tag`, if a dish that is still allowed carries it. */
function oftenRule(key: string, what: string, tag: string | undefined, options: readonly HowOften[], lib: SetupLibrary, answers: Answers): Draft[] {
  const option = options.find((o) => o.id === answers[key]?.[0]);
  if (!option || tag === undefined || !allowedDishes(lib, answers).some((d) => hasTag(d, tag))) return [];
  if (option.max === 0) return [{ key, name: `No ${what.toLowerCase()}`, spec: { template: 'exclude', params: { match: is('tags', tag) } } }];
  if (option.min === undefined && option.max === undefined) return [];
  // Never more often than there are days for it.
  const min = option.min === undefined ? undefined : Math.min(option.min, meatDays(lib, answers, tag));
  if (min === 0) return [];
  const { max } = option;
  return [{
    key,
    name: `${what} ${oftenText(min, max)}`,
    spec: { template: 'limit', params: { match: is('tags', tag), per: 'week', ...(min !== undefined && { min }), ...(max !== undefined && { max }) } },
  }];
}

/** "No breakfast on weekdays": the skip rule's own words, as a name. */
const ruleName = (spec: RuleSpecInput): string => describeSpec(RuleSpecSchema.parse(spec)).replace(/^Skip /, 'No ');

const MAKERS: readonly RuleMaker[] = [
  {
    id: 'diet',
    step: 'diet',
    make: (lib, answers) => {
      const without = dietWithout(lib, answers);
      if (without.length === 0) return [];
      const proteins = leftOutProteins(lib, answers).map((c) => c.label.toLowerCase());
      const name = proteins.length ? `No ${list(proteins, 'or')}` : answers.diet?.[0] === 'egg' ? 'No meat or fish' : 'No meat, fish or egg';
      return [{ key: 'diet', name, spec: { template: 'exclude', params: { match: tagged(without) } } }];
    },
  },
  {
    id: 'veg-days',
    step: 'diet',
    make: (lib, answers) => {
      const without = vegDayWithout(lib);
      const days = DAYS.filter((d) => answers['veg-days']?.includes(d));
      if (!without || days.length === 0) return [];
      return [{
        key: 'veg-days',
        name: days.length === DAYS.length ? 'Vegetarian every day' : `Vegetarian on ${list(days.map(titleCase))}`,
        spec: { template: 'exclude', params: { match: tagged(without), ...(days.length < DAYS.length && { scope: { days } }) } },
      }];
    },
  },
  {
    // One rule per meal, so each reads as it was asked and can be switched off alone.
    id: 'skip',
    step: 'meals',
    make: (_lib, answers) => MEALS.flatMap((meal): Draft[] => {
      const days = skippedDays(answers, meal);
      if (days.length === 0) return [];
      const spec: RuleSpecInput = { template: 'skip_meal', params: { scope: { meals: [meal], ...(days.length < DAYS.length && { days }) } } };
      return [{ key: `skip:${meal}`, name: ruleName(spec), spec }];
    }),
  },
  {
    // One rule per category ("Rice only at lunch"), so a dish in a category added later is free to be planned anywhere.
    id: 'meals',
    step: 'meals',
    make: (lib, answers) => {
      if (MEALS.every((m) => answers[mainQuestion(m)] === undefined)) return [];
      const chosen = (meal: Meal) => answers[mainQuestion(meal)] ?? [];
      return mainCategories(lib).flatMap((c): Draft[] => {
        const meals = MEALS.filter((m) => chosen(m).length === 0 || chosen(m).includes(String(c.id)));
        if (meals.length === MEALS.length) return [];
        const match = is('category', c.id);
        const label = categoryLabel(c);
        return [meals.length === 0
          ? { key: mealSetupKey(c.id), name: `No ${label.toLowerCase()}`, spec: { template: 'exclude', params: { match } } }
          : { key: mealSetupKey(c.id), name: `${label} only at ${list(meals)}`, spec: { template: 'allowed_meals', params: { match, meals } } }];
      });
    },
  },
  {
    id: 'with',
    step: 'meals',
    make: (lib, answers) => lib.parts.flatMap((part): Draft[] => {
      const meals = MEALS.filter((m) => answers[sidesQuestion(m)]?.includes(String(part.id)));
      if (meals.length === 0) return [];
      // A main dish this side never goes with is enough by itself: no curry is asked for beside pasta.
      const apart = [...keptFrom(lib, part.id)].filter((id) => lib.categories.some((c) => c.id === id));
      const match = apart.length ? any(is('part', part.id), oneOf('category', apart)) : is('part', part.id);
      return [{
        key: `with:${part.id}`,
        name: `${part.name} at ${meals.length === MEALS.length ? 'every meal' : list(meals)}`,
        spec: { template: 'require', params: { match, ...(meals.length < MEALS.length && { scope: { meals } }) } },
      }];
    }),
  },
  {
    // A side asked for at some meals is not wanted at the others. Without this a count (fish twice a week, mostly South
    // Indian) puts it wherever it fits, such as fish curry at breakfast. Always: as a preference, some seeds still did.
    id: 'without',
    step: 'meals',
    make: (lib, answers) => lib.parts.flatMap((part): Draft[] => {
      const meals = MEALS.filter((m) => answers[sidesQuestion(m)]?.includes(String(part.id)));
      if (meals.length === 0 || meals.length === MEALS.length) return [];
      return [{
        key: `without:${part.id}`,
        name: `No ${singularNoun(part.name)} at ${list(MEALS.filter((m) => !meals.includes(m)), 'or')}`,
        spec: { template: 'allowed_meals', params: { match: is('part', part.id), meals } },
      }];
    }),
  },
  { id: 'meat-often', step: 'often', make: (lib, answers) => oftenRule('meat-often', 'Meat or fish', meatTag(lib), MEAT_OFTEN, lib, answers) },
  { id: 'fish-often', step: 'often', make: (lib, answers) => oftenRule('fish-often', 'Fish', fishTag(lib), FISH_OFTEN, lib, answers) },
  {
    // A preferred count, not a strong preference: a preference keeps pulling until no other region is left, a count stops
    // once it is met, and being preferred it never makes a week fail.
    id: 'region',
    step: 'region',
    make: (lib, answers) => {
      const tag = answers.region?.[0];
      if (tag === undefined) return [];
      if (tag === NO_REGION) return eachCuisine(lib, answers);
      const label = SETUP_STEPS.find((s) => s.id === 'region')!.questions[0].choices(lib, answers).find((c) => c.id === tag)?.label;
      if (!label) return [];
      const min = Math.round(dishesAWeek(lib, answers) * REGION_SHARE);
      return [{ key: 'region', name: `${label} dishes`, spec: { template: 'limit', params: { match: all(oneOf('part', lib.parts.filter((p) => p.varied).map((p) => p.id)), is('tags', tag)), per: 'week', min, strength: 'prefer' } } }];
    },
  },
  {
    id: 'never',
    step: 'never',
    make: (lib, answers) => {
      const ids = neverDishes(lib, answers);
      if (ids.length === 0) return [];
      const names = [...new Set(lib.dishes.filter((d) => ids.includes(d.id)).map((d) => d.name))];
      const name = names.length > 3 ? `Never ${names.slice(0, 2).join(', ')} and ${names.length - 2} more dishes` : `Never ${list(names, 'or')}`;
      return [{ key: 'never', name, spec: { template: 'exclude', params: { match: ids.length === 1 ? is('id', ids[0]) : oneOf('id', ids) } } }];
    },
  },
];

/** The step that answers a setup rule, by its key; undefined for a key no maker has. */
export const stepOfKey = (key: string): string | undefined => MAKERS.find((m) => m.id === key.split(':')[0])?.step;

/** The rules the answers become, validated as the rule editor validates a draft. */
export function setupRules(lib: SetupLibrary, answers: Answers): SetupRule[] {
  return MAKERS.flatMap((m) => m.make(lib, answers)).map(({ key, name, spec }) => {
    const draft = validateDraft({ name, spec });
    if (!draft.ok) throw new Error(`setup made an invalid rule "${name}": ${Object.values(draft.errors).join('; ')}`);
    return { setup_key: key, name: draft.name, spec: draft.spec };
  });
}
