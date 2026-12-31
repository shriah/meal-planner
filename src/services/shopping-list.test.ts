import { describe, expect, it } from 'vitest';
import type { ComponentRecord } from '@/types/component';
import type { IngredientRecord, ShoppingListRecord } from '@/types/ingredient';
import type { PlanSlot, WeeklyPlan } from '@/types/plan';
import { buildShoppingList, shoppingListText } from './shopping-list';

const dish = (id: number, name: string, ingredients?: string[]): ComponentRecord => ({ id, name, part_id: 1, tags: {}, created_at: '', ...(ingredients && { ingredients }) });
const DISHES = [
  dish(1, 'Sambar', ['Toor dal', 'Tomato', 'Oil']),
  dish(2, 'Tomato Rice', ['Rice', ' TOMATO ']),
  dish(3, 'Khichdi'),
  dish(4, 'Rasam', ['Tamarind']),
];
const INGREDIENTS: IngredientRecord[] = [
  { key: 'tomato', name: 'Tomato', group: 'vegetables' },
  { key: 'toordal', name: 'Toor dal', group: 'grains' },
  { key: 'rice', name: 'Rice', group: 'grains' },
  { key: 'oil', name: 'Oil', group: 'staples' },
];
const slot = (more: Partial<PlanSlot>): PlanSlot => ({ day: 'monday', meal_slot: 'lunch', parts: {}, ...more });
const build = (slots: PlanSlot[], list?: Partial<ShoppingListRecord>, dishes = DISHES) =>
  buildShoppingList({ plan: { slots }, dishes, ingredients: INGREDIENTS, list: list && { ticked: [], own: [], ...list } });
const names = (list: ReturnType<typeof build>) => list.sections.map((s) => [s.id, s.items.map((i) => i.name)]);

describe('buildShoppingList', () => {
  it('lists each ingredient once, by shop group, with the dishes it is for', () => {
    const list = build([slot({ parts: { 1: [2], 2: [1] } }), slot({ day: 'tuesday', parts: { 1: [2] } }), slot({ day: 'friday', parts: { 9: [4] } })]);

    expect(names(list)).toEqual([['vegetables', ['Tomato']], ['grains', ['Rice', 'Toor dal']], ['other', ['Tamarind']]]);
    expect(list.sections[0].items[0]).toMatchObject({ dishes: ['Sambar', 'Tomato Rice'], own: false, ticked: false });
    expect(list.staples.map((i) => i.name)).toEqual(['Oil']);
  });

  it('names a dish once when a curry and an extra share its name', () => {
    const list = build([slot({ parts: { 2: [1], 4: [5] } })], undefined, [...DISHES, dish(5, 'Sambar', ['Tomato'])]);
    expect(list.sections[0].items[0].dishes).toEqual(['Sambar']);
  });

  it('ignores a skipped meal, even one that still holds dishes', () => {
    const list = build([slot({ parts: { 1: [2] } }), slot({ meal_slot: 'dinner', skipped: true, parts: { 2: [1, 3] } })]);

    expect(names(list)).toEqual([['vegetables', ['Tomato']], ['grains', ['Rice']]]);
    expect(list.missing).toEqual([]);
    expect(build([slot({ skipped: true })]).planned).toBe(false);
  });

  it('does not count a dish for the meal it is leftovers at, but does where it is cooked', () => {
    const leftover = slot({ meal_slot: 'dinner', parts: { 1: [2], 2: [1, 3] }, leftovers: { 1: 'monday-lunch', 3: 'sunday-dinner' } });

    expect(names(build([leftover]))).toEqual([['vegetables', ['Tomato']], ['grains', ['Rice']]]);
    expect(build([leftover]).missing).toEqual([]);
    expect(names(build([slot({ parts: { 2: [1] } }), leftover]))).toEqual([['vegetables', ['Tomato']], ['grains', ['Rice', 'Toor dal']]]);
  });

  it('names planned dishes without ingredients, an empty list included, and skips a deleted dish', () => {
    const list = build([slot({ parts: { 1: [3, 5, 99] } })], undefined, [...DISHES, dish(5, 'Poha', [])]);
    expect(list.missing).toEqual([{ id: 3, name: 'Khichdi' }, { id: 5, name: 'Poha' }]);
    expect(list.planned).toBe(true);
  });

  it('keeps ticks by ingredient, so they hold when other dishes need it', () => {
    const list = { ticked: ['tomato', 'spinach'] };
    for (const id of [1, 2]) expect(build([slot({ parts: { 1: [id] } })], list).sections[0].items[0]).toMatchObject({ name: 'Tomato', ticked: true });
  });

  it('puts own lines in their shop group, once with an ingredient of the same name, and never in the collapsed group', () => {
    const list = build([slot({ parts: { 1: [2] } })], { own: ['tomato', 'Dish soap', 'oil'] });

    expect(names(list)).toEqual([['vegetables', ['Tomato']], ['grains', ['Rice']], ['other', ['Dish soap', 'Oil']]]);
    expect(list.sections[0].items[0]).toMatchObject({ own: true, dishes: ['Tomato Rice'] });
    expect(list.staples).toEqual([]);
  });

  it('has only own lines for a week with no plan', () => {
    const list = buildShoppingList({ plan: undefined, dishes: DISHES, ingredients: INGREDIENTS, list: { ticked: [], own: ['Milk'] } });
    expect(list).toMatchObject({ planned: false, missing: [], staples: [] });
    expect(names(list)).toEqual([['other', ['Milk']]]);
  });
});

describe('shoppingListText', () => {
  it('holds what is not ticked, by group, then what to check at home and the dishes without ingredients', () => {
    const plan: WeeklyPlan = { slots: [slot({ parts: { 1: [2, 3], 2: [1] } })] };
    const list = buildShoppingList({ plan, dishes: DISHES, ingredients: INGREDIENTS, list: { ticked: ['tomato', 'rice'], own: ['Soap'] } });

    expect(shoppingListText(list, 'Dec 28 – Jan 3, 2027')).toBe(
      'Shopping list, Dec 28 – Jan 3, 2027\n\nLentils, rice and flour\n- Toor dal\n\nOther\n- Soap\n\nCheck at home: Oil\n\nNo ingredients listed for: Khichdi',
    );
  });
});
