import { SHARED } from './common';
import type { Cuisine } from './types';

/** A library with somewhere to put dishes and none in it, for somebody who adds their own. */
export const ownDishes: Cuisine = {
  id: 'own',
  label: 'Only my own dishes',
  examples: [],
  hint: 'Start with an empty library and add dishes yourself',
  alone: true,
  parts: SHARED.parts,
  categories: [],
  tags: SHARED.tags,
  ingredients: {},
  dishes: [],
};
