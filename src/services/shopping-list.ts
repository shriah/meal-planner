import { ingredientKey } from '@/lib/ingredients';
import type { ComponentRecord } from '@/types/component';
import { SHOP_GROUPS, type IngredientRecord, type ShopGroupId, type ShoppingListRecord } from '@/types/ingredient';
import type { WeeklyPlan } from '@/types/plan';

export interface ShoppingItem {
  key: string;
  name: string;
  group: ShopGroupId;
  /** The planned dishes that need it, by name; none for a line only the person added. */
  dishes: string[];
  own: boolean;
  ticked: boolean;
}

export interface ShoppingSection { id: ShopGroupId; label: string; items: ShoppingItem[] }

export interface ShoppingList {
  /** The filled shop groups, in shop order, without `staples`. */
  sections: ShoppingSection[];
  /** What most kitchens have already, shown apart. */
  staples: ShoppingItem[];
  /** Planned dishes nobody has given ingredients. */
  missing: { id: number; name: string }[];
  /** Whether the week has any dish to cook. */
  planned: boolean;
}

/** The dishes to cook in a week: not those of a skipped meal, nor one eaten as leftovers of an earlier meal. */
function dishesToCook(plan: WeeklyPlan | undefined): Set<number> {
  return new Set((plan?.slots ?? []).flatMap((slot) =>
    slot.skipped ? [] : Object.values(slot.parts).flat().filter((id) => slot.leftovers?.[id] === undefined)));
}

/** A week's shopping list, worked out from its plan and what the person ticked and added. */
export function buildShoppingList({ plan, dishes, ingredients, list }: {
  plan: WeeklyPlan | undefined;
  dishes: readonly ComponentRecord[];
  ingredients: readonly IngredientRecord[];
  list: Pick<ShoppingListRecord, 'ticked' | 'own'> | undefined;
}): ShoppingList {
  const cooking = dishesToCook(plan);
  const planned = dishes.filter((d) => cooking.has(d.id));
  const known = new Map(ingredients.map((i) => [i.key, i]));
  const ticked = new Set(list?.ticked);
  const items = new Map<string, ShoppingItem>();

  const itemFor = (name: string): ShoppingItem => {
    const key = ingredientKey(name);
    const item = items.get(key)
      ?? { key, name: known.get(key)?.name ?? name, group: known.get(key)?.group ?? 'other', dishes: [], own: false, ticked: ticked.has(key) };
    items.set(key, item);
    return item;
  };
  for (const dish of planned) {
    for (const name of dish.ingredients ?? []) {
      const item = itemFor(name);
      if (!item.dishes.includes(dish.name)) item.dishes.push(dish.name);
    }
  }
  for (const name of list?.own ?? []) {
    const item = itemFor(name);
    item.own = true;
    // Asked for by name, so it is not put away with the things usually at home.
    if (item.group === 'staples') item.group = 'other';
  }

  const inGroup = (id: ShopGroupId) => [...items.values()].filter((i) => i.group === id).sort((a, b) => a.name.localeCompare(b.name));
  return {
    sections: SHOP_GROUPS.filter((g) => g.id !== 'staples').map((g) => ({ ...g, items: inGroup(g.id) })).filter((s) => s.items.length > 0),
    staples: inGroup('staples'),
    missing: planned.filter((d) => !d.ingredients?.length).map(({ id, name }) => ({ id, name })),
    planned: planned.length > 0,
  };
}

/** The list as text to send: what is not ticked yet, by shop group, and the dishes it cannot speak for. */
export function shoppingListText(list: ShoppingList, weekLabel: string): string {
  const open = (items: readonly ShoppingItem[]) => items.filter((i) => !i.ticked).map((i) => i.name);
  const blocks = list.sections.flatMap(({ label, items }) => {
    const names = open(items);
    return names.length ? [[label, ...names.map((n) => `- ${n}`)].join('\n')] : [];
  });
  const staples = open(list.staples);
  if (staples.length) blocks.push(`Check at home: ${staples.join(', ')}`);
  if (list.missing.length) blocks.push(`No ingredients listed for: ${[...new Set(list.missing.map((d) => d.name))].join(', ')}`);
  return [`Shopping list, ${weekLabel}`, ...blocks].join('\n\n');
}
