import { describe, expect, it } from 'vitest';
import { compileRules, partsOfDishes, rulePartsOf, tagIdsOf } from '@/rules';
import { CUISINES } from '.';
import { addCuisines, NO_LIBRARY, type LibraryRows } from './add-cuisines';

const AT = '2027-01-01T00:00:00.000Z';
const make = (...ids: string[]) => addCuisines(NO_LIBRARY, ids, AT);
const named = <T extends { name: string }>(rows: readonly T[], name: string): T => {
  const row = rows.find((r) => r.name === name);
  if (!row) throw new Error(`no ${name}`);
  return row;
};
const names = (rows: readonly { name: string }[]) => rows.map((r) => r.name);
/** A dish's tag names. */
const tags = (lib: LibraryRows, dish: string) =>
  lib.tagGroups.flatMap((g) => (named(lib.dishes, dish).tags[g.id] ?? []).map((id) => g.values.find((v) => v.id === id)!.name));

/** Everything a person could see twice, or a rule could name that is not there. */
function expectWhole(lib: LibraryRows) {
  const unique = (rows: readonly string[]) => expect(rows.filter((r, i) => rows.indexOf(r) !== i)).toEqual([]);
  unique(lib.parts.map((p) => p.name));
  unique(lib.categories.map((c) => `${c.part_id}:${c.name.toLowerCase()}`));
  unique(lib.dishes.map((d) => `${d.part_id}:${d.name.toLowerCase()}`));
  unique(lib.tagGroups.map((g) => g.name));
  for (const g of lib.tagGroups) unique(g.values.flatMap((v) => [v.name.toLowerCase(), String(v.id)]));
  unique(lib.ingredients.map((i) => i.key));
  unique(lib.rules.map((r) => r.name));
  for (const rows of [lib.parts, lib.categories, lib.dishes, lib.tagGroups, lib.rules]) unique(rows.map((r) => String(r.id)));
  const { issues } = compileRules([...lib.rules], {
    components: new Set(lib.dishes.map((d) => d.id)),
    categories: new Set(lib.categories.map((c) => c.id)),
    parts: new Set(lib.parts.map((p) => p.id)),
    categoryPart: new Map(lib.categories.map((c) => [c.id, c.part_id!])),
    partOf: partsOfDishes(lib.dishes),
    tags: tagIdsOf(lib.tagGroups),
  }, rulePartsOf(lib.parts));
  expect(issues).toEqual([]);
  for (const d of lib.dishes) {
    expect(lib.parts.some((p) => p.id === d.part_id), d.name).toBe(true);
    if (d.category_id != null) expect(lib.categories.find((c) => c.id === d.category_id)?.part_id, d.name).toBe(d.part_id);
  }
}

describe('a new library', () => {
  it.each(CUISINES.map((c) => [c.id, c] as const))('of %s alone is whole, with only its own parts', (id, cuisine) => {
    const lib = make(id);
    expectWhole(lib);
    expect(lib.dishes).toHaveLength(cuisine.dishes.length);
    expect(names(lib.parts)).toEqual([...cuisine.parts].sort((a, b) => a.order - b.order).map((p) => p.name));
  });

  it('names nothing Indian for somebody who did not choose it', () => {
    const others = CUISINES.filter((c) => c.id !== 'indian').map((c) => c.id);
    expect(JSON.stringify({ ...make(...others), cuisines: [] })).not.toMatch(/curr(y|ies)\b|subzi|tiffin|paneer|jain|non-veg|eggetarian|indian|konkan/i);
  });

  it('of an Indian and an Italian household has both kinds of side, kept to their own main dishes', () => {
    const lib = make('italian', 'indian');
    expectWhole(lib);
    expect(names(lib.parts)).toEqual(['Main', 'Curry', 'Subzi', 'Side', 'Extras']);
    expect(names(lib.rules)).toEqual(expect.arrayContaining([
      'No curry with Italian dishes', 'No subzi with Italian dishes', 'No side with Indian dishes', 'At most one Side per meal', 'Sides only when a rule asks for them',
    ]));
    expect(tags(lib, 'Idli')).toEqual(expect.arrayContaining(['south-indian', 'indian']));
    expect(tags(lib, 'Mushroom Risotto')).toEqual(expect.arrayContaining(['veg', 'cheese', 'italian']));
    // One thing to buy goes by one name.
    expect(named(lib.dishes, 'Roast Peppers').ingredients).toContain('Capsicum');
    expect(lib.ingredients.map((i) => i.name)).not.toContain('Bell pepper');
  });

  it('is the same whatever order the cuisines were chosen in', () => {
    expect(make('mexican', 'indian', 'chinese')).toEqual(make('chinese', 'mexican', 'indian'));
  });

  it('of every cuisine at once is whole', () => {
    expectWhole(make(...CUISINES.map((c) => c.id)));
  });

  it('of nothing but own dishes has parts, tags and default rules, and no dish, category or meal rule', () => {
    const lib = make('own');
    expect([lib.dishes, lib.categories, lib.ingredients]).toEqual([[], [], []]);
    expect(names(lib.parts)).toEqual(['Main', 'Side']);
    expect(names(lib.tagGroups)).toEqual(['Dietary', 'Protein']);
    expect(lib.rules.every((r) => r.default_key || r.name === 'At most one Side per meal')).toBe(true);
  });
});

describe('a library that is there already', () => {
  /** Rows of `before` that are not the very same object in `after`. */
  const touched = <T,>(before: readonly T[], after: readonly T[]) => before.filter((row) => !after.includes(row));
  const old = { ...make('indian'), lastId: 500 };

  it('gains a cuisine and keeps every row, but for a tag group that gains values and the default rules nobody edited', () => {
    const lib = addCuisines(old, ['italian'], AT);
    expectWhole(lib);
    for (const table of ['parts', 'categories', 'dishes', 'ingredients'] as const) expect(touched<unknown>(old[table], lib[table]), table).toEqual([]);
    expect(names(touched(old.tagGroups, lib.tagGroups))).toEqual(['Protein', 'Region']);
    const region = lib.tagGroups.find((g) => g.legacy === 'regional')!;
    expect(region.values.slice(0, 4)).toEqual(old.tagGroups.find((g) => g.legacy === 'regional')!.values);
    expect(touched(old.rules, lib.rules).map((r) => r.default_key)).toEqual(['variety', 'spacing', 'sides-only-when-asked']);
    expect(names(lib.parts)).toEqual(['Base', 'Curry', 'Subzi', 'Extras', 'Side']);
    // No new row takes an id a saved plan may still name.
    const fresh = [...lib.dishes.slice(old.dishes.length), ...lib.categories.slice(old.categories.length), ...lib.rules.slice(old.rules.length), lib.parts[4]];
    expect(Math.min(...fresh.map((r) => r.id))).toBe(501);
  });

  it('is not changed by a cuisine it was given, even with every dish of it deleted', () => {
    const emptied = { ...old, dishes: [] };
    expect(addCuisines(emptied, ['indian'], AT)).toBe(emptied);
    expect(addCuisines(old, [], AT)).toBe(old);
  });

  it('never gets back a deleted dish, part, tag or tag group when a cuisine is added', () => {
    const shared = make('italian');
    const side = named(shared.parts, 'Side');
    const cut: LibraryRows = {
      ...shared,
      lastId: 500,
      parts: shared.parts.filter((p) => p !== side),
      dishes: shared.dishes.filter((d) => d.part_id !== side.id && d.name !== 'Minestrone'),
      tagGroups: shared.tagGroups.filter((g) => g.name !== 'Protein').map((g) => (g.name === 'Dietary' ? { ...g, values: g.values.filter((v) => v.name !== 'vegan') } : g)),
      rules: [],
    };
    const lib = addCuisines(cut, ['mexican'], AT);
    expectWhole(lib);
    expect(names(lib.parts)).toEqual(['Main']);
    expect(names(lib.dishes)).not.toContain('Minestrone');
    expect(names(lib.dishes)).not.toContain('Guacamole with Tortilla Chips');
    expect(names(lib.dishes)).toContain('Mushroom Tacos');
    expect(names(lib.tagGroups)).not.toContain('Protein');
    expect(names(named(lib.tagGroups, 'Dietary').values)).not.toContain('vegan');
    // A default rule that was deleted stays deleted.
    expect(lib.rules.filter((r) => r.default_key)).toEqual([]);
  });

  it('keeps an edited default rule, a renamed part and category, and a dish of the same name', () => {
    const spacing = named(old.rules, 'No dish on the same or next day');
    const mine = { ...spacing, spec: { ...spacing.spec, params: { ...spacing.spec.params, within: 4 } } } as typeof spacing;
    const own = { ...old.dishes[0], id: 400, name: 'mushroom risotto ' };
    const edited: LibraryRows = {
      ...old,
      parts: old.parts.map((p) => (p.name === 'Base' ? { ...p, name: 'Thali' } : p)),
      dishes: [...old.dishes, own],
      rules: old.rules.map((r) => (r === spacing ? mine : r)),
    };
    const lib = addCuisines(edited, ['italian'], AT);
    expect(lib.rules).toContain(mine);
    expect(lib.dishes).toContain(own);
    expect(names(lib.dishes)).not.toContain('Mushroom Risotto');
    expect(lib.parts[0].name).toBe('Thali');
    expect(named(lib.dishes, 'Minestrone').part_id).toBe(lib.parts[0].id);
  });

  it('uses a part, category and tag the person made under the same name', () => {
    const lib = addCuisines({
      ...old,
      parts: [...old.parts, { id: 40, name: 'side', position: 4, varied: true, created_at: AT }],
      categories: [...old.categories, { id: 41, name: 'soups and salads', part_id: 1, created_at: AT }],
    }, ['italian'], AT);
    expect(named(lib.dishes, 'Garlic Bread').part_id).toBe(40);
    expect(named(lib.dishes, 'Minestrone').category_id).toBe(41);
  });

  it('starts again with parts when it was emptied of them all', () => {
    const lib = addCuisines({ ...NO_LIBRARY, cuisines: ['italian'], lastId: 500 }, ['mexican'], AT);
    expect(names(lib.parts)).toEqual(['Main', 'Side']);
    expect(lib.dishes.length).toBeGreaterThan(30);
  });
});
