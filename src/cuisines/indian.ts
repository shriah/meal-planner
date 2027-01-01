import { POORI_SEED, SEED_COMPONENTS, seededComesWith, seededDays, seededPairing } from '@/db/seed-data';
import { STARTER_DISH_INGREDIENTS, STARTER_INGREDIENTS_BY_GROUP } from '@/db/starter-ingredients';
import { CURRY_CATEGORIES, DIETARY_TAGS, OCCASION_TAGS, PROTEIN_TAGS, REGIONAL_TAGS } from '@/types/component';
import type { Cuisine, CuisineDish } from './types';

// The app began as an Indian planner, so these dishes are written in the terms dishes had then (`db/seed-data.ts`), which
// the upgrades and the rule cases still read. Here they are put in a cuisine's terms.

const dishes = [POORI_SEED, ...SEED_COMPONENTS.filter((d) => d.name !== POORI_SEED.name)].map((d): CuisineDish => {
  const part = d.componentType!;
  const category = d.base_type ?? d.extra_category ?? d.curry_category;
  const goesWith = part === 'curry' ? seededPairing(d.name) : undefined;
  const comesWith = part === 'base' ? seededComesWith(d.name) : undefined;
  const days = seededDays(d.name);
  return {
    name: d.name,
    part,
    ...(category !== undefined && { category }),
    diet: d.dietary_tags ?? [],
    ...(d.protein_tag !== undefined && { protein: d.protein_tag }),
    regions: d.regional_tags ?? [],
    occasions: d.occasion_tags ?? [],
    ingredients: STARTER_DISH_INGREDIENTS[d.name] ?? [],
    ...(days && { days }),
    ...(goesWith && { goesWith }),
    ...(comesWith && { comesWith: { part: 'extra', dishes: comesWith } }),
    ...(d === POORI_SEED && { meals: ['breakfast'] }),
  };
});

export const indian: Cuisine = {
  id: 'indian',
  label: 'Indian',
  examples: ['Masala Dosa', 'Dal Tadka'],
  region: 'indian',
  regions: REGIONAL_TAGS,
  parts: [
    { key: 'base', name: 'Base', nameInMix: 'Main', varied: true, order: 0, usual: [] },
    { key: 'curry', name: 'Curry', varied: true, order: 1, usual: ['lunch', 'dinner'] },
    { key: 'subzi', name: 'Subzi', varied: true, order: 2, usual: ['lunch'] },
    { key: 'extra', name: 'Extras', varied: false, order: 4, usual: [] },
  ],
  categories: [
    { part: 'base', name: 'rice-based', label: 'Rice', usual: ['lunch'] },
    { part: 'base', name: 'bread-based', label: 'Breads', usual: ['dinner'] },
    { part: 'base', name: 'other', label: 'Tiffin', usual: ['breakfast'] },
    ...['liquid', 'crunchy', 'condiment', 'dairy', 'sweet'].map((name) => ({ part: 'extra' as const, name })),
    ...CURRY_CATEGORIES.map((name) => ({ part: 'curry' as const, name })),
  ],
  categoryMeals: [
    { category: 'other', name: 'Other: breakfast and dinner', meals: ['breakfast', 'dinner'] },
    { category: 'rice-based', name: 'Rice-based: lunch only', meals: ['lunch'] },
    { category: 'bread-based', name: 'Bread-based: dinner only', meals: ['dinner'] },
  ],
  tags: { dietary: { values: DIETARY_TAGS }, protein: { values: PROTEIN_TAGS }, occasion: { values: OCCASION_TAGS } },
  calls: {
    'Bell pepper': 'Capsicum', Cilantro: 'Coriander leaves', Cumin: 'Jeera', Eggplant: 'Brinjal', Flour: 'Maida', 'Green beans': 'Beans', Okra: 'Bhindi', Shrimp: 'Prawns',
    'White fish': 'Fish', Yogurt: 'Curd',
  },
  ingredients: STARTER_INGREDIENTS_BY_GROUP,
  dishes,
};
