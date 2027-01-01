// What a dish is tagged is what people rely on not to be served, so it is read again here from what the dish is made of.
import { describe, expect, it } from 'vitest';
import { STARTER_INGREDIENTS } from '@/db/starter-ingredients';
import { ingredientKey } from '@/lib/ingredients';
import { MEALS } from '@/planner';
import { CUISINES, CUISINES_WHEN_SKIPPED, type Cuisine } from '.';

/** The cuisines written with the shared parts; the Indian dishes are checked in `starter-ingredients.test.ts`. */
const SHARED = CUISINES.filter((c) => c.parts.some((p) => p.key === 'side'));
const WITH_DISHES = CUISINES.filter((c) => c.dishes.length > 0);

/** Every ingredient of animal origin, by what it is: an ingredient that is in no list fails the test below until it is judged. */
const FLESH = new Set([
  'Chicken', 'White fish', 'Clams', 'Shrimp', 'Canned tuna', 'Ground beef', 'Beef steak', 'Beef stewing steak', 'Ground pork', 'Pork shoulder', 'Pancetta', 'Prosciutto', 'Ground lamb',
  'Oyster sauce', 'Mole paste',
]);
const EGG = new Set(['Eggs']);
/** Holds milk, honey or egg, or often does as sold, so a dish with it is not called vegan. */
const NOT_VEGAN = new Set([
  'Bread', 'Butter', 'Ciabatta', 'Cream', 'Honey', 'Labneh', 'Milk', 'Muesli', 'Pizza dough', 'Sour cream', 'Vegetarian cheddar', 'Vegetarian enchilada sauce', 'Vegetarian halloumi',
  'Vegetarian mozzarella', 'Vegetarian parmesan', 'Vegetarian pesto', 'Vegetarian queso fresco', 'Vegetarian ricotta', 'Yogurt',
]);
/** Names that mean meat, fish, egg or animal rennet unless the name says otherwise. */
const SUSPECT = /anchov|bacon|beef|broth|carnitas|cheddar|cheese|chicken|chorizo|clam|duck|egg|enchilada sauce|feta|fish|gelatin|gnocchi|halloumi|ham\b|lamb|lard|lasagne|meat|mole|mozzarella|noodle|oyster|pancetta|parmesan|pecorino|pesto|pork|prosciutto|queso|refried|ricotta|salami|sausage|shrimp|stock|tortilla|tuna|wrapper|worcester/i;
const SAYS_SAFE = /^Vegetarian |^Vegetable stock$|^Egg-free |\(no lard\)$|^Corn tortillas$|^Tortilla chips$|^Rice noodles$|^Eggplant$/;

const dishesOf = (cuisines: readonly Cuisine[]) => cuisines.flatMap((c) => c.dishes.map((dish) => ({ cuisine: c, dish })));

describe('what the dishes are tagged', () => {
  it.each(dishesOf(SHARED).map(({ cuisine, dish }) => [cuisine.id, dish.name, dish] as const))('%s: %s', (_cuisine, _name, dish) => {
    const has = (set: ReadonlySet<string>) => dish.ingredients.filter((i) => set.has(i));
    const isMeat = has(FLESH).length > 0;
    const isEgg = has(EGG).length > 0;
    expect(dish.diet.includes('non-veg'), `made of ${dish.ingredients.join(', ')}`).toBe(isMeat);
    // Egg is said only of a dish without meat, as the Indian dishes do: the vegetarian diets leave out either.
    expect(dish.diet.includes('eggetarian')).toBe(isEgg && !isMeat);
    expect(dish.diet.includes('veg')).toBe(!isMeat && !isEgg);
    if (dish.diet.includes('vegan')) expect([...has(NOT_VEGAN), ...has(EGG), ...has(FLESH)]).toEqual([]);
    // A protein named is one it is made of.
    const made = dish.ingredients.join(' ');
    const PROTEIN: Record<string, RegExp> = {
      fish: /fish|tuna|clams|shrimp/i, chicken: /chicken/i, beef: /beef/i, pork: /pork|pancetta|prosciutto/i, lamb: /lamb/i, egg: /Eggs/, tofu: /tofu/i, cheese: /cheddar|mozzarella|parmesan|ricotta|halloumi|queso|pesto/i,
      'beans and lentils': /beans|chickpea|lentil|hummus/i,
    };
    expect(dish.protein).toBeDefined();
    if (dish.protein !== 'none') expect(made).toMatch(PROTEIN[dish.protein!]);
    // "None" hides nothing somebody counts by.
    else expect(isMeat || isEgg).toBe(false);
  });

  it('names an ingredient that could hide meat, fish, egg or rennet as the kind without it, or counts it as meat or egg', () => {
    const names = [...new Set(dishesOf(SHARED).flatMap(({ dish }) => dish.ingredients))];
    expect(names.filter((n) => SUSPECT.test(n) && !SAYS_SAFE.test(n) && !FLESH.has(n) && !EGG.has(n))).toEqual([]);
  });

  it('says in its name what a vegetarian dish known with meat is', () => {
    const veg = dishesOf(SHARED).filter(({ dish }) => dish.diet.includes('veg')).map(({ dish }) => dish.name);
    expect(veg.filter((n) => /chicken|beef|pork|lamb|fish|shrimp|tuna|egg\b|eggs/i.test(n))).toEqual([]);
  });
});

describe('each cuisine', () => {
  it.each(WITH_DISHES.map((c) => [c.id, c] as const))('%s is whole', (_id, c) => {
    const listed = Object.values(c.ingredients).flat();
    expect(new Set(listed.map(ingredientKey)).size).toBe(listed.length);
    const used = new Set(c.dishes.flatMap((d) => d.ingredients));
    expect([...used].filter((i) => !listed.includes(i)), 'has no aisle').toEqual([]);
    // The salt every kitchen has is the one thing the Indian list keeps for itself.
    expect(listed.filter((i) => !used.has(i) && i !== 'Salt'), 'is in no dish').toEqual([]);
    for (const d of c.dishes) {
      expect(c.parts.map((p) => p.key), d.name).toContain(d.part);
      if (d.category !== undefined) expect(c.categories.some((k) => k.part === d.part && k.name === d.category), `${d.name}: ${d.category}`).toBe(true);
      for (const v of d.diet) expect(c.tags.dietary?.values, d.name).toContain(v);
      if (d.protein !== undefined) expect(c.tags.protein?.values, d.name).toContain(d.protein);
      expect(new Set(d.ingredients).size, d.name).toBe(d.ingredients.length);
      expect(d.ingredients.length, d.name).toBeGreaterThan(0);
    }
    expect(c.examples).toHaveLength(2);
    for (const name of c.examples) expect(c.dishes.map((d) => d.name)).toContain(name);
  });

  it.each(SHARED.filter((c) => c.dishes.length > 0).map((c) => [c.id, c] as const))('%s fills a varied vegetarian week, main dish and side', (_id, c) => {
    const veg = c.dishes.filter((d) => d.diet.includes('veg'));
    for (const meal of MEALS) {
      const categories = c.categories.filter((k) => k.usual?.includes(meal)).map((k) => k.name);
      expect(veg.filter((d) => categories.includes(d.category!)).length, meal).toBeGreaterThanOrEqual(5);
    }
    expect(veg.filter((d) => d.part === 'side').length).toBeGreaterThanOrEqual(5);
    // Each main dish is in one category, so every one has a meal.
    expect(c.dishes.filter((d) => d.part !== 'side' && d.category === undefined)).toEqual([]);
  });
});

describe('the cuisines together', () => {
  it('have ids, dish names and words of their own', () => {
    expect(new Set(CUISINES.map((c) => c.id)).size).toBe(CUISINES.length);
    const names = dishesOf(CUISINES).map(({ dish }) => `${dish.part}:${dish.name.toLowerCase()}`);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    // The same name for a main-dish category means the same category: setup reads its words and usual meals by name.
    const categories = new Map<string, unknown>();
    for (const c of CUISINES) {
      for (const k of c.categories.filter((x) => x.usual)) {
        const said = { label: k.label, usual: k.usual };
        expect(categories.get(k.name) ?? said, k.name).toEqual(said);
        categories.set(k.name, said);
      }
    }
  });

  it('put an ingredient in the same aisle, by whichever name', () => {
    const calls = new Map(CUISINES.flatMap((c) => Object.entries(c.calls ?? {})));
    const aisle = new Map(STARTER_INGREDIENTS.map((i) => [i.key, i.group as string]));
    for (const c of CUISINES) {
      for (const [group, names] of Object.entries(c.ingredients)) {
        for (const name of names) {
          const key = ingredientKey(calls.get(name) ?? name);
          expect(aisle.get(key) ?? group, `${c.id}: ${name}`).toBe(group);
          aisle.set(key, group);
        }
      }
    }
  });

  it('have one for somebody who skips', () => {
    expect(CUISINES_WHEN_SKIPPED).toHaveLength(1);
  });
});
