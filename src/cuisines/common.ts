// What the cuisines without parts or categories of their own share: a main dish with a side.
import type { DietaryTag } from '@/types/component';
import type { Cuisine, CuisineCategory, CuisineDish, CuisinePart } from './types';

export const MAIN: CuisinePart = { key: 'base', name: 'Main', varied: true, order: 0, usual: [] };
export const SIDE: CuisinePart = { key: 'side', name: 'Side', varied: true, order: 3, usual: ['dinner'] };

export const BREAKFAST = 'Breakfast dishes';
export const SOUPS = 'Soups and salads';
export const WRAPS = 'Wraps and sandwiches';
export const PASTA = 'Pasta and grains';
export const COOKED = 'Cooked dishes';

export const CATEGORIES: readonly CuisineCategory[] = [
  { part: MAIN.key, name: BREAKFAST, usual: ['breakfast'] },
  { part: MAIN.key, name: SOUPS, usual: ['lunch'] },
  { part: MAIN.key, name: WRAPS, usual: ['lunch'] },
  { part: MAIN.key, name: PASTA, usual: ['lunch', 'dinner'] },
  { part: MAIN.key, name: COOKED, usual: ['dinner'] },
];

/** General words for the Dietary values the old list named, and the proteins the shared cuisines use. */
export const TAGS: Cuisine['tags'] = {
  dietary: { values: ['veg', 'non-veg', 'vegan', 'eggetarian'], words: { veg: 'vegetarian', 'non-veg': 'meat or fish', eggetarian: 'with egg' } },
  protein: { values: ['fish', 'chicken', 'egg', 'none', 'beans and lentils', 'cheese', 'tofu', 'beef', 'pork', 'lamb'] },
};

export const SHARED: Pick<Cuisine, 'parts' | 'categories' | 'tags'> = { parts: [MAIN, SIDE], categories: CATEGORIES, tags: TAGS };

/**
 * The strictest diet a dish suits, as tags. `veg` is without egg, as the Dietary group has always meant it. Say `vegan`
 * only when no ingredient as commonly sold holds milk, egg or honey.
 */
const DIETS = {
  vegan: ['veg', 'vegan'],
  veg: ['veg'],
  egg: ['eggetarian'],
  meat: ['non-veg'],
} as const satisfies Record<string, readonly DietaryTag[]>;
type Diet = keyof typeof DIETS;

/** `[name, diet, protein, ingredients]` */
type Row = readonly [string, Diet, string, readonly string[]];
const dish = (part: CuisinePart, category: string | undefined, [name, diet, protein, ingredients]: Row): CuisineDish =>
  ({ name, part: part.key, ...(category !== undefined && { category }), diet: DIETS[diet], protein, ingredients });

export const mains = (category: string, rows: readonly Row[]): CuisineDish[] => rows.map((row) => dish(MAIN, category, row));
export const sides = (rows: readonly Row[]): CuisineDish[] => rows.map((row) => dish(SIDE, undefined, row));
