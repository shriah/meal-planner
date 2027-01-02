// Guided setup as data: the steps, their questions, and the answers each question offers for a given library. A question
// with no choices is not asked, so a part, category or tag the person deleted leaves its question out. What the answers
// become is in `rules.ts`.
import { CUISINES } from '@/cuisines';
import { convertedTag, convertedValueIds } from '@/db/parts';
import { DAYS, isLeaf, MEALS, type Day, type Meal } from '@/planner';
import { listWords } from '@/lib/list-words';
import { parseSpec, type RuleRecord } from '@/rules';
import type { CategoryRecord } from '@/types/category';
import type { ComponentRecord } from '@/types/component';
import type { PartRecord } from '@/types/part';
import type { TagGroupRecord } from '@/types/tags';

export interface SetupLibrary {
  dishes: readonly ComponentRecord[];
  categories: readonly CategoryRecord[];
  /** In meal order. */
  parts: readonly PartRecord[];
  tagGroups: readonly TagGroupRecord[];
  rules: readonly RuleRecord[];
  /** The cuisines it was given before this run; none is a library that is still to be made. */
  cuisines: readonly string[];
  /** Ids of the rows that come with the cuisines chosen in this run. */
  added: { categories: ReadonlySet<number>; parts: ReadonlySet<number> };
}

/** Chosen choice ids by question id. A question left out was skipped or not asked; an empty list is "no preference". */
export type Answers = Readonly<Record<string, readonly string[]>>;

export interface Choice {
  id: string;
  label: string;
  hint?: string;
  /** Heading the choice is listed under. */
  group?: string;
  /** Chosen instead of the others, not with them. */
  alone?: boolean;
}

export interface Question {
  id: string;
  label: string;
  help?: string;
  /** `one`: exactly one; `many` and `days`: any number, none meaning no preference; `dishes`: any number, with a search. */
  pick: 'one' | 'many' | 'days' | 'dishes';
  choices(lib: SetupLibrary, answers: Answers): Choice[];
  /** The answer it starts with, by choice id; one the library does not offer is ignored. */
  start(lib: SetupLibrary): readonly string[];
  /** Whether it has to be answered to go on; it then starts with no answer. */
  required?(lib: SetupLibrary): boolean;
  /** Its choices are rows of the library, so an answer means nothing once other cuisines are chosen. */
  aboutRows?: true;
  /** A choice that came with a cuisine chosen in this run: a saved answer could not name it, so it is answered as at the start. */
  isAdded?(lib: SetupLibrary, id: string): boolean;
}

export interface SetupStep {
  id: string;
  title(lib: SetupLibrary): string;
  note?(lib: SetupLibrary): string | undefined;
  questions: readonly Question[];
}

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A stored name as a label: "south-indian" reads "South Indian". */
const nameLabel = (name: string) => name.split('-').map(titleCase).join(' ');
const always = (title: string) => () => title;

// ─── Reading the library ──────────────────────────────────────────────────────

export const hasTag = (dish: Pick<ComponentRecord, 'tags'>, tag: string): boolean => {
  const [group, value] = tag.split(':').map(Number);
  return dish.tags[group]?.includes(value) ?? false;
};

/** The first part: every meal is one dish of it. */
const mainPart = (lib: SetupLibrary) => lib.parts[0];
/** The parts a meal may be asked to come with: those the planner varies, after the first. */
const sideParts = (lib: SetupLibrary) => lib.parts.slice(1).filter((p) => p.varied && lib.dishes.some((d) => d.part_id === p.id));

/** The first part's categories that hold a dish. */
export const mainCategories = (lib: SetupLibrary) =>
  lib.categories.filter((c) => c.part_id === mainPart(lib)?.id && lib.dishes.some((d) => d.category_id === c.id));

/** What the cuisines say of the first part's categories, by stored name; a renamed or new category goes by its own name. */
const STARTING_CATEGORIES = new Map(CUISINES.flatMap((c) => c.categories.filter((k) => k.usual).map((k) => [k.name, k] as const)));
export const categoryLabel = (c: Pick<CategoryRecord, 'name'>): string => STARTING_CATEGORIES.get(c.name)?.label ?? nameLabel(c.name);
/** The meals a starting part is asked for at to begin with, by its marker. */
const USUAL_PART = new Map(CUISINES.flatMap((c) => c.parts.map((p) => [p.key, p.usual] as const)));

/** The first part's categories a side never goes with, as the library's rules say ("No curry with Italian dishes"). */
export function keptFrom(lib: SetupLibrary, partId: number): Set<number> {
  return new Set(lib.rules.flatMap((rule) => {
    const parsed = rule.enabled ? parseSpec(rule.spec) : undefined;
    if (!parsed?.ok || parsed.spec.template !== 'avoid_with') return [];
    const { match, with: other, scope, strength } = parsed.spec.params;
    if (strength !== 'must' || scope || !isLeaf(match) || match.field !== 'part' || match.op !== 'eq' || match.value !== partId) return [];
    return isLeaf(other) && other.field === 'category' && (other.op === 'in' || other.op === 'eq') ? [other.value].flat().map(Number) : [];
  }));
}

// ─── Cuisines ─────────────────────────────────────────────────────────────────

export const CUISINE = 'cuisine';
/** Whether setup is making the library: until then there is nothing else to ask about. */
const isUnmade = (lib: SetupLibrary) => lib.cuisines.length === 0;

function cuisineChoices(lib: SetupLibrary): Choice[] {
  return CUISINES.filter((c) => isUnmade(lib) || (!c.alone && !lib.cuisines.includes(c.id))).map((c) => ({
    id: c.id,
    label: c.label,
    hint: c.hint ?? `${c.dishes.length} dishes, such as ${c.examples.join(' and ')}`,
    ...(c.alone && { alone: true }),
  }));
}

// ─── What people eat ──────────────────────────────────────────────────────────

/** The starting Dietary values that are not vegetarian. */
export const MEAT = 'non-veg';
const EGG = 'eggetarian';

/** Diets as the Dietary values they leave out. */
const DIETS: readonly (Choice & { without: readonly string[] })[] = [
  { id: 'veg', label: 'Vegetarian', hint: 'No meat, fish or egg', without: [MEAT, EGG] },
  { id: 'egg', label: 'Vegetarian with eggs', hint: 'No meat or fish', without: [MEAT] },
  { id: 'all', label: 'Meat or fish too', hint: 'You choose which ones', without: [] },
];

/** `values` as Dietary tags, or undefined unless the library still has every one of them. */
function dietaryTags(lib: SetupLibrary, values: readonly string[]): string[] | undefined {
  const tags = values.map((v) => convertedTag(lib.tagGroups, 'dietary', v));
  return tags.every((t) => t !== undefined) ? tags : undefined;
}

export const PROTEINS = 'proteins';

/** What a household that eats meat may choose between: the proteins of the library's meat and fish dishes, and egg. */
function proteinChoices(lib: SetupLibrary, answers: Answers): Choice[] {
  if (answers.diet?.[0] !== 'all') return [];
  const meat = meatTag(lib);
  const group = lib.tagGroups.find((g) => g.legacy === 'protein');
  const dishes = meat === undefined ? [] : lib.dishes.filter((d) => hasTag(d, meat));
  const none = convertedValueIds('protein').get('none');
  const choices = (group?.values ?? [])
    .map((v) => ({ id: `${group!.id}:${v.id}`, label: nameLabel(v.name), value: v.id }))
    .filter(({ id, value }) => value !== none && dishes.some((d) => hasTag(d, id)))
    .map(({ id, label }) => ({ id, label }));
  // Egg is told by the Dietary tag, as the other diets tell it.
  const egg = convertedTag(lib.tagGroups, 'dietary', EGG);
  if (egg !== undefined && lib.dishes.some((d) => hasTag(d, egg))) choices.push({ id: egg, label: 'Egg' });
  return choices.length > 1 ? choices : [];
}

/** The proteins a household that eats meat did not choose; none until it has chosen. */
export const leftOutProteins = (lib: SetupLibrary, answers: Answers): Choice[] =>
  (answers[PROTEINS]?.length ? proteinChoices(lib, answers).filter((c) => !answers[PROTEINS].includes(c.id)) : []);

/** The tags the chosen diet leaves out; none when it was not answered. */
export const dietWithout = (lib: SetupLibrary, answers: Answers): string[] =>
  [...(dietaryTags(lib, DIETS.find((d) => d.id === answers.diet?.[0])?.without ?? []) ?? []), ...leftOutProteins(lib, answers).map((c) => c.id)];
/** The tags a vegetarian day leaves out. */
export const vegDayWithout = (lib: SetupLibrary): string[] | undefined => dietaryTags(lib, [MEAT, EGG]);

/** The dishes the answers so far still allow. */
export function allowedDishes(lib: SetupLibrary, answers: Answers): ComponentRecord[] {
  const without = dietWithout(lib, answers);
  const never = new Set(neverDishes(lib, answers));
  return lib.dishes.filter((d) => !never.has(d.id) && !without.some((t) => hasTag(d, t)));
}

// ─── Meals eaten ──────────────────────────────────────────────────────────────

export const SKIP = 'skip';
export const skipDaysQuestion = (meal: Meal) => `skip-${meal}`;
export const mainQuestion = (meal: Meal) => `main-${meal}`;
export const sidesQuestion = (meal: Meal) => `with-${meal}`;

/** The days a meal is not eaten at home, in week order. */
export const skippedDays = (answers: Answers, meal: Meal): Day[] =>
  answers[SKIP]?.includes(meal) ? DAYS.filter((d) => answers[skipDaysQuestion(meal)]?.includes(d)) : [];
/** How many times each meal is eaten in a week. */
export const mealsAWeek = (answers: Answers, meal: Meal): number => DAYS.length - skippedDays(answers, meal).length;

/** Whether the answers leave room for a dish at a meal: its category is chosen there, or its part goes with the meal. */
function fitsMeal(lib: SetupLibrary, answers: Answers, dish: ComponentRecord, meal: Meal): boolean {
  if (dish.part_id === mainPart(lib)?.id) {
    const chosen = answers[mainQuestion(meal)] ?? [];
    return chosen.length === 0 || chosen.includes(String(dish.category_id));
  }
  // A part asked for at no meal is not kept out of any.
  const asked = MEALS.filter((m) => answers[sidesQuestion(m)]?.includes(String(dish.part_id)));
  return asked.length === 0 || asked.includes(meal);
}

/** The days each dish may be planned on, as the rules it owns say; a dish without one may be on any. */
function ownDays(lib: SetupLibrary): Map<number, readonly Day[]> {
  return new Map(lib.rules.flatMap((rule) => {
    const parsed = rule.enabled && rule.owner_component_id !== undefined ? parseSpec(rule.spec) : undefined;
    return parsed?.ok && parsed.spec.template === 'allowed_days' && parsed.spec.params.strength === 'must' ? [[rule.owner_component_id!, parsed.spec.params.days] as const] : [];
  }));
}

/** The days on which a meat or fish dish carrying `tag` can be eaten: one it may be planned on, not a vegetarian day, at a meal eaten at home. */
export function meatDays(lib: SetupLibrary, answers: Answers, tag: string): number {
  const own = ownDays(lib);
  const dishes = allowedDishes(lib, answers).filter((d) => hasTag(d, tag))
    .map((d) => ({ days: own.get(d.id) ?? DAYS, meals: MEALS.filter((meal) => fitsMeal(lib, answers, d, meal)) }));
  return DAYS.filter((day) => !answers['veg-days']?.includes(day)
    && dishes.some((d) => d.days.includes(day) && d.meals.some((meal) => !skippedDays(answers, meal).includes(day)))).length;
}

// ─── How often ────────────────────────────────────────────────────────────────

export interface HowOften extends Choice {
  min?: number;
  max?: number;
}

export const MEAT_OFTEN: readonly HowOften[] = [
  { id: 'once', label: 'Once a week', min: 1, max: 1 },
  { id: 'some', label: '2 or 3 times a week', min: 2, max: 3 },
  { id: 'often', label: '4 or 5 times a week', min: 4, max: 5 },
  { id: 'any', label: 'No preference' },
];
export const FISH_OFTEN: readonly HowOften[] = [
  { id: 'never', label: 'No fish', max: 0 },
  { id: 'once', label: 'At least once a week', min: 1 },
  { id: 'twice', label: 'At least twice a week', min: 2 },
  { id: 'any', label: 'No preference' },
];

/** The library's tag for meat and fish dishes, and for fish alone. */
export const meatTag = (lib: SetupLibrary) => convertedTag(lib.tagGroups, 'dietary', MEAT);
export const fishTag = (lib: SetupLibrary) => convertedTag(lib.tagGroups, 'protein', 'fish');

const offers = (lib: SetupLibrary, answers: Answers, tag: string | undefined): tag is string =>
  tag !== undefined && meatDays(lib, answers, tag) > 0;

function fishChoices(lib: SetupLibrary, answers: Answers): readonly HowOften[] {
  const [meat, fish] = [meatTag(lib), fishTag(lib)];
  if (!offers(lib, answers, meat) || !offers(lib, answers, fish)) return [];
  // Somebody whose only meat is fish has just said how often.
  if (!allowedDishes(lib, answers).some((d) => hasTag(d, meat) && !hasTag(d, fish))) return [];
  // Fish counts towards meat and fish, so it cannot be asked for more often than both.
  const most = MEAT_OFTEN.find((o) => o.id === answers['meat-often']?.[0])?.max ?? Infinity;
  // "No fish" is for somebody who was not asked what they eat, or skipped it.
  return FISH_OFTEN.filter((o) => (o.min ?? 0) <= most && (o.max !== 0 || !answers[PROTEINS]?.length));
}

// ─── Region ───────────────────────────────────────────────────────────────────

/** A week cannot lean on a region with fewer dishes than this. */
export const REGION_MIN_DISHES = 10;
export const NO_REGION = 'mix';

function regionChoices(lib: SetupLibrary, answers: Answers): Choice[] {
  const group = lib.tagGroups.find((g) => g.legacy === 'regional');
  if (!group) return [];
  const everywhere = convertedValueIds('regional').get('pan-indian');
  const dishes = allowedDishes(lib, answers);
  const regions = group.values
    .filter((v) => {
      const count = dishes.filter((d) => hasTag(d, `${group.id}:${v.id}`)).length;
      // One that every dish carries says nothing.
      return v.id !== everywhere && count >= REGION_MIN_DISHES && count < dishes.length;
    })
    .map((v) => ({ id: `${group.id}:${v.id}`, label: `Mostly ${nameLabel(v.name)}` }));
  return regions.length ? [{ id: NO_REGION, label: 'A mix of everything' }, ...regions] : [];
}

const CUISINE_REGIONS = new Set(CUISINES.map((c) => c.region));
/** The cuisines a week could lean to, as tags with their names, without the regions within one. */
export function cuisineTags(lib: SetupLibrary, answers: Answers): { tag: string; label: string }[] {
  const group = lib.tagGroups.find((g) => g.legacy === 'regional');
  const offered = new Set(regionChoices(lib, answers).map((c) => c.id));
  return (group?.values ?? []).filter((v) => CUISINE_REGIONS.has(v.name) && offered.has(`${group!.id}:${v.id}`)).map((v) => ({ tag: `${group!.id}:${v.id}`, label: nameLabel(v.name) }));
}

// ─── Dishes never wanted ──────────────────────────────────────────────────────

/** Every dish sharing a name with a chosen one: Sambar is both a curry and an extra. */
export function neverDishes(lib: SetupLibrary, answers: Answers): number[] {
  const chosen = new Set(answers.never ?? []);
  const names = new Set(lib.dishes.filter((d) => chosen.has(String(d.id))).map((d) => d.name));
  return lib.dishes.filter((d) => names.has(d.name)).map((d) => d.id);
}

function dishChoices(lib: SetupLibrary, answers: Answers): Choice[] {
  const without = dietWithout(lib, answers);
  const seen = new Set<string>();
  return lib.parts.flatMap((part) => lib.dishes
    .filter((d) => d.part_id === part.id && !without.some((t) => hasTag(d, t)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((d) => {
      if (seen.has(d.name)) return [];
      seen.add(d.name);
      return [{ id: String(d.id), label: d.name, group: part.name }];
    }));
}

// ─── The steps ────────────────────────────────────────────────────────────────

const DAY_CHOICES: Choice[] = DAYS.map((d: Day) => ({ id: d, label: titleCase(d).slice(0, 3) }));

const WEEKDAYS: readonly Day[] = DAYS.slice(0, 5);

const skipQuestions: Question[] = [
  {
    id: SKIP,
    label: 'Any meals you do not eat at home?',
    help: 'Choose none to plan every meal.',
    pick: 'many',
    choices: (lib) => (lib.dishes.length > 0 ? MEALS.map((meal) => ({ id: meal, label: titleCase(meal) })) : []),
    start: () => [],
  },
  // The days are asked only of a meal chosen above, so a household that eats everything at home sees one row.
  ...MEALS.map((meal): Question => ({
    id: skipDaysQuestion(meal),
    label: `Days without ${meal}`,
    pick: 'days',
    choices: (_lib, answers) => (answers[SKIP]?.includes(meal) ? DAY_CHOICES : []),
    start: () => WEEKDAYS,
  })),
];

const mealQuestions = (meal: Meal): Question[] => [
  {
    id: mainQuestion(meal),
    label: titleCase(meal),
    pick: 'many',
    choices: (lib, answers) => (mealsAWeek(answers, meal) === 0 ? [] : mainCategories(lib)).map((c) => ({ id: String(c.id), label: categoryLabel(c) })),
    start: (lib) => mainCategories(lib).filter((c) => STARTING_CATEGORIES.get(c.name)?.usual?.includes(meal)).map((c) => String(c.id)),
    aboutRows: true,
    isAdded: (lib, id) => lib.added.categories.has(Number(id)),
  },
  {
    id: sidesQuestion(meal),
    label: `Also at ${meal}`,
    pick: 'many',
    choices: (lib, answers) => (mealsAWeek(answers, meal) === 0 ? [] : sideParts(lib)).map((p) => ({ id: String(p.id), label: p.name })),
    start: (lib) => sideParts(lib).filter((p) => p.legacy && USUAL_PART.get(p.legacy)?.includes(meal)).map((p) => String(p.id)),
    aboutRows: true,
    isAdded: (lib, id) => lib.added.parts.has(Number(id)),
  },
];

export const SETUP_STEPS: readonly SetupStep[] = [
  {
    id: CUISINE,
    title: (lib) => (isUnmade(lib) ? 'What do you cook?' : 'Do you cook anything else?'),
    // Those the library was given are not offered again, so the step says where they are.
    note: (lib) => {
      const given = CUISINES.filter((c) => !c.alone && lib.cuisines.includes(c.id)).map((c) => c.label);
      return given.length ? `Already in your library: ${listWords(given)}.` : undefined;
    },
    questions: [
      {
        id: CUISINE,
        label: 'Cuisines',
        help: 'Choose one or more. Each gives you dishes to start with, and you can add your own.',
        pick: 'many',
        choices: cuisineChoices,
        start: () => [],
        required: isUnmade,
      },
    ],
  },
  {
    id: 'diet',
    title: always('What do you eat?'),
    questions: [
      {
        id: 'diet',
        label: 'What you eat',
        pick: 'one',
        // A single diet is no question.
        choices: (lib) => {
          if (lib.dishes.length === 0) return [];
          const known = DIETS.filter((d) => dietaryTags(lib, d.without));
          return known.length > 1 ? known.map(({ id, label, hint }) => ({ id, label, hint })) : [];
        },
        // Nobody is taken for a vegetarian, and nobody gets meat by only pressing Next.
        start: () => [],
        required: () => true,
      },
      {
        id: PROTEINS,
        label: 'Which of these do you eat?',
        help: 'The others are left out of every plan.',
        pick: 'many',
        choices: proteinChoices,
        // Nobody gets a meat they did not choose.
        start: () => [],
        required: () => true,
        aboutRows: true,
      },
      {
        id: 'veg-days',
        label: 'Fully vegetarian days',
        help: 'No meat, fish or egg on these days. Leave empty if there are none.',
        pick: 'days',
        choices: (lib, answers) => (lib.dishes.length > 0 && answers.diet && answers.diet[0] !== 'veg' && vegDayWithout(lib) ? DAY_CHOICES : []),
        start: () => [],
      },
    ],
  },
  {
    id: 'meals',
    title: always('What are your meals like?'),
    note: (lib) => {
      const categories = mainCategories(lib);
      const examples = categories.map((c) =>
        `${categoryLabel(c)}: ${lib.dishes.filter((d) => d.category_id === c.id).slice(0, categories.length > 5 ? 2 : 3).map((d) => d.name).join(', ')}`);
      return examples.length ? `Choose one or more for each meal, or none if anything will do. For example:\n${examples.join('\n')}` : undefined;
    },
    questions: [...skipQuestions, ...MEALS.flatMap(mealQuestions)],
  },
  {
    id: 'often',
    title: always('How often do you eat meat and fish?'),
    questions: [
      {
        id: 'meat-often',
        label: 'Meat or fish',
        pick: 'one',
        choices: (lib, answers) => (offers(lib, answers, meatTag(lib)) ? MEAT_OFTEN.map(({ id, label }) => ({ id, label })) : []),
        start: () => ['some'],
      },
      {
        id: 'fish-often',
        label: 'Fish',
        pick: 'one',
        choices: (lib, answers) => fishChoices(lib, answers).map(({ id, label }) => ({ id, label })),
        start: () => ['any'],
      },
    ],
  },
  {
    id: 'region',
    title: always('Which food do you cook most?'),
    questions: [
      {
        id: 'region',
        label: 'Cuisine or region',
        help: 'The week leans this way; other dishes still appear.',
        pick: 'one',
        choices: regionChoices,
        start: () => [NO_REGION],
        aboutRows: true,
      },
    ],
  },
  {
    id: 'never',
    title: always('Is there anything you never want?'),
    questions: [
      {
        id: 'never',
        label: 'Dishes to leave out',
        help: 'Tap a dish to leave it out of every plan.',
        pick: 'dishes',
        choices: dishChoices,
        start: () => [],
        aboutRows: true,
      },
    ],
  },
];

// ─── Answers ──────────────────────────────────────────────────────────────────

/** The part of `ids` still on offer; undefined when nothing can be read from them. */
function validAnswer(q: Question, choices: readonly Choice[], ids: readonly string[] | undefined): readonly string[] | undefined {
  if (!ids) return undefined;
  const valid = choices.filter((c) => ids.includes(c.id)).map((c) => c.id);
  if (q.pick === 'one') return valid.length ? valid.slice(0, 1) : undefined;
  // Every choice it named is gone: that is not the same as "no preference".
  return valid.length || ids.length === 0 ? valid : undefined;
}

/**
 * The answer to every question asked of this library, in order: what was edited now, else what was saved last time, else
 * the starting answer. A skipped step has only what was saved before.
 */
export function answersFor(lib: SetupLibrary, edited: Answers, saved: Answers = {}, skipped: ReadonlySet<string> = new Set()): Answers {
  const out: Record<string, readonly string[]> = {};
  for (const step of SETUP_STEPS) {
    for (const q of step.questions) {
      const choices = q.choices(lib, out);
      if (choices.length === 0) continue;
      const old = validAnswer(q, choices, saved[q.id]);
      const was = old?.length && q.isAdded ? [...old, ...(validAnswer(q, choices, q.start(lib)) ?? []).filter((id) => !old.includes(id) && q.isAdded!(lib, id))] : old;
      // An empty answer stays empty: it already leaves room for everything.
      const answer = skipped.has(step.id)
        ? was
        : validAnswer(q, choices, edited[q.id]) ?? was ?? validAnswer(q, choices, q.start(lib)) ?? (q.required?.(lib) ? undefined : q.pick === 'one' ? [choices[choices.length - 1].id] : []);
      if (answer) out[q.id] = answer;
    }
  }
  return out;
}

/** Whether a question asked has to be answered before going on. */
export const isMissing = (lib: SetupLibrary, answers: Answers, question: Question): boolean => !!question.required?.(lib) && !answers[question.id]?.length;

/** What of `edited` still means the same once other cuisines are chosen. */
export function withoutRows(edited: Answers): Answers {
  const aboutRows = new Set(SETUP_STEPS.flatMap((s) => s.questions).filter((q) => q.aboutRows).map((q) => q.id));
  return Object.fromEntries(Object.entries(edited).filter(([id]) => !aboutRows.has(id)));
}

export interface AskedQuestion { question: Question; choices: Choice[] }

/** The steps to show for these answers, each with the questions that have choices; a step with none is left out. */
export function askedSteps(lib: SetupLibrary, answers: Answers): { step: SetupStep; questions: AskedQuestion[] }[] {
  return SETUP_STEPS
    .map((step) => ({ step, questions: step.questions.map((question) => ({ question, choices: question.choices(lib, answers) })).filter((q) => q.choices.length > 0) }))
    .filter((s) => s.questions.length > 0);
}
