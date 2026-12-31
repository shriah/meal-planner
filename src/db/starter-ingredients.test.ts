import { describe, expect, it } from 'vitest';
import { ingredientKey } from '@/lib/ingredients';
import { POORI_SEED, SEED_COMPONENTS } from './seed-data';
import type { ComponentRecord } from '@/types/component';
import { STARTER_DISH_INGREDIENTS, STARTER_INGREDIENTS, withStarterIngredients } from './starter-ingredients';

const DISHES = [POORI_SEED, ...SEED_COMPONENTS];
const group = new Map(STARTER_INGREDIENTS.map((i) => [i.name, i.group]));
/** Starter dishes made of, or bought as, one or two things. */
const PLAIN = [
  'Plain Rice', 'Basmati Rice', 'Brown Rice', 'Chapati', 'Roti', 'Paratha', 'Papad', 'Fryums', 'Mango Pickle', 'Lime Pickle',
  'Mixed Pickle', 'Curd / Yogurt', 'Ghee',
];

describe('starter ingredients', () => {
  it('cover all 87 starter dishes and no other', () => {
    expect(DISHES).toHaveLength(87);
    expect(Object.keys(STARTER_DISH_INGREDIENTS).sort()).toEqual([...new Set(DISHES.map((d) => d.name))].sort());
  });

  it('are three to eight a dish, except the plain ones', () => {
    for (const [dish, names] of Object.entries(STARTER_DISH_INGREDIENTS)) {
      expect(new Set(names).size, dish).toBe(names.length);
      expect(names.length, dish).toBeLessThanOrEqual(8);
      if (PLAIN.includes(dish)) expect(names.length, dish).toBeLessThan(3);
      else expect(names.length, dish).toBeGreaterThanOrEqual(3);
    }
  });

  it('have one spelling each, and a shop group', () => {
    expect(new Set(STARTER_INGREDIENTS.map((i) => i.key)).size).toBe(STARTER_INGREDIENTS.length);
    expect([...new Set(Object.values(STARTER_DISH_INGREDIENTS).flat())].filter((name) => !group.has(name))).toEqual([]);
  });

  it('agree with what the dishes are tagged', () => {
    for (const dish of DISHES) {
      const names = STARTER_DISH_INGREDIENTS[dish.name];
      const animal = names.filter((n) => group.get(n) === 'meat' || group.get(n) === 'dairy' || n === 'Ghee');
      if (dish.dietary_tags?.includes('vegan')) expect(animal, dish.name).toEqual([]);
      else if (dish.dietary_tags?.includes('veg')) expect(animal.filter((n) => group.get(n) === 'meat' || n === 'Eggs'), dish.name).toEqual([]);
    }
  });

  it('are given only to a dish that has none', () => {
    expect(withStarterIngredients<Pick<ComponentRecord, 'name' | 'ingredients'>>({ name: 'idli' }).ingredients).toEqual(STARTER_DISH_INGREDIENTS.Idli);
    for (const dish of [{ name: 'Idli', ingredients: ['Batter'] }, { name: 'Rava Idli' }]) expect(withStarterIngredients(dish)).toBe(dish);
  });

  it('compare names ignoring case and spaces', () => {
    expect(ingredientKey(' Curry  Leaves')).toBe(ingredientKey('curryleaves'));
  });
});
