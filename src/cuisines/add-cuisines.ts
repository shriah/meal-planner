// Makes the rows a library gains from the cuisines somebody chose: their parts, categories, tags, dishes, ingredients and
// starting rules. Pure, so setup can ask about a library that is not stored yet. It only ever adds: every row already
// there is the same object in the result, except a tag group that gains a value and a default rule nobody edited that
// follows the new parts (as it does when a part is added by hand).
import { convertedValueIds, nextTagValueId, tagNameKey } from '@/db/parts';
import { ingredientKey } from '@/lib/ingredients';
import { listWords } from '@/lib/list-words';
import { DAYS, is, MEALS, oneOf } from '@/planner';
import { capRules, dayRule, defaultRules, exclusionRule, linkRule, pairingRule, sameSpec, singularNoun, type RuleRecord } from '@/rules';
import { mealSetupKey } from '@/setup/keys';
import type { CategoryRecord } from '@/types/category';
import type { ComponentRecord } from '@/types/component';
import type { IngredientRecord, ShopGroupId } from '@/types/ingredient';
import type { PartRecord, StartingPartKey } from '@/types/part';
import type { ConvertedTagGroupKey, TagGroupRecord, TagValue } from '@/types/tags';
import { cuisinesOf, type Cuisine, type CuisineDish, type CuisinePart } from '.';

export interface LibraryRows {
  /** In meal order. */
  parts: readonly PartRecord[];
  categories: readonly CategoryRecord[];
  tagGroups: readonly TagGroupRecord[];
  dishes: readonly ComponentRecord[];
  rules: readonly RuleRecord[];
  ingredients: readonly IngredientRecord[];
  /** Ids of the cuisines it was given. */
  cuisines: readonly string[];
  /** No id up to this one is given to a new row: a saved plan may still name a row that was deleted. */
  lastId: number;
}

export const NO_LIBRARY: LibraryRows = { parts: [], categories: [], tagGroups: [], dishes: [], rules: [], ingredients: [], cuisines: [], lastId: 0 };

type NewRule = Omit<RuleRecord, 'id' | 'enabled' | 'created_at'>;

/** What a new library allows of the extras at each meal. */
const EXTRA_LIMITS = { breakfast: 2, lunch: 3, dinner: 3 };
const GROUPS: Record<ConvertedTagGroupKey, { name: string; multiple: boolean }> = {
  dietary: { name: 'Dietary', multiple: true },
  protein: { name: 'Protein', multiple: false },
  regional: { name: 'Cuisine', multiple: true },
  occasion: { name: 'Occasion', multiple: true },
};
const GROUP_KEYS = Object.keys(GROUPS) as ConvertedTagGroupKey[];

const sameName = (a: string, b: string) => tagNameKey(a) === tagNameKey(b);

/** Gives new rows the ids after the last one used. */
function numbering(rows: readonly { id: number }[], lastId: number) {
  let last = rows.reduce((max, r) => Math.max(max, r.id), lastId);
  return () => (last += 1);
}

const mainPart = (c: Cuisine): CuisinePart => c.parts.reduce((first, p) => (p.order < first.order ? p : first));

/** The regions a cuisine's dishes may carry. Beside other cuisines, one with regions of its own is a region too. */
const regionsOf = (c: Cuisine, mixed: boolean): readonly string[] => [...(c.regions ?? []), ...(c.region !== undefined && (mixed || !c.regions) ? [c.region] : [])];

const valuesOf = (c: Cuisine, key: ConvertedTagGroupKey, mixed: boolean): readonly string[] =>
  key === 'regional' ? regionsOf(c, mixed) : c.tags[key]?.values ?? [];

/** `lib` with the cuisines of `ids` it was not given yet. */
export function addCuisines(lib: LibraryRows, ids: readonly string[], created_at: string): LibraryRows {
  const given = cuisinesOf(lib.cuisines);
  const added = cuisinesOf(ids).filter((c) => !lib.cuisines.includes(c.id));
  if (added.length === 0) return lib;
  const all = [...given, ...added];
  const mixed = all.length > 1;

  const { parts, partOf } = addParts(lib, given, added, mixed, created_at);
  const { tagGroups, tagsOf } = addTags(lib, given, added, mixed, created_at);
  const { categories, categoryOf } = addCategories(lib, added, partOf, created_at);

  const nextDish = numbering(lib.dishes, lib.lastId);
  const taken = new Set(lib.dishes.map((d) => `${d.part_id}:${tagNameKey(d.name)}`));
  const calls = new Map(all.flatMap((c) => Object.entries(c.calls ?? {})));
  const called = (ingredient: string) => calls.get(ingredient) ?? ingredient;
  const made = added.flatMap((cuisine) => cuisine.dishes.flatMap((dish): { dish: CuisineDish; row: ComponentRecord }[] => {
    const part_id = partOf(dish.part);
    // The part was deleted, or the person has the dish already.
    if (part_id === undefined || taken.has(`${part_id}:${tagNameKey(dish.name)}`)) return [];
    taken.add(`${part_id}:${tagNameKey(dish.name)}`);
    const category_id = dish.category === undefined ? undefined : categoryOf(dish.part, dish.category);
    return [{
      dish,
      row: { id: nextDish(), name: dish.name, part_id, ...(category_id !== undefined && { category_id }), tags: tagsOf(cuisine, dish), ingredients: dish.ingredients.map(called), created_at },
    }];
  }));

  const known = new Set(lib.ingredients.map((i) => i.key));
  const ingredients = added.flatMap((c) => (Object.entries(c.ingredients) as [ShopGroupId, readonly string[]][])
    .flatMap(([group, names]) => names.map((n) => ({ key: ingredientKey(called(n)), name: called(n), group }))))
    .filter((i) => !known.has(i.key) && known.add(i.key));

  const { changed, fresh } = startingRules(lib, all, added, { parts, categories, made, partOf, categoryOf });
  const nextRule = numbering(lib.rules, lib.lastId);
  return {
    parts,
    categories,
    tagGroups,
    dishes: [...lib.dishes, ...made.map((m) => m.row)],
    rules: [...lib.rules.map((r) => changed.get(r.id) ?? r), ...fresh.map((r) => ({ ...r, id: nextRule(), enabled: true, created_at }))],
    ingredients: [...lib.ingredients, ...ingredients],
    cuisines: [...lib.cuisines, ...added.map((c) => c.id)],
    lastId: lib.lastId,
  };
}

type PartOf = (key: StartingPartKey) => number | undefined;
type CategoryOf = (part: StartingPartKey, name: string) => number | undefined;

function addParts(lib: LibraryRows, given: readonly Cuisine[], added: readonly Cuisine[], mixed: boolean, created_at: string) {
  const next = numbering(lib.parts, lib.lastId);
  const parts = [...lib.parts];
  const ids = new Map<StartingPartKey, number>();
  // A part an earlier cuisine brought that is no longer here was deleted, and stays so. A library emptied of every part starts again.
  const hadBefore = new Set(lib.parts.length === 0 ? [] : given.flatMap((c) => c.parts.map((p) => p.key)));
  const wanted = new Map(added.flatMap((c) => c.parts.map((p) => [p.key, p] as const)));
  for (const part of [...wanted.values()].sort((a, b) => a.order - b.order)) {
    const isMain = added.some((c) => mainPart(c).key === part.key);
    const name = mixed ? part.nameInMix ?? part.name : part.name;
    // Every meal is one dish of the first part, whatever it is called now.
    const here = isMain ? parts[0] : parts.find((p) => p.legacy === part.key) ?? parts.find((p) => sameName(p.name, name));
    if (here) ids.set(part.key, here.id);
    else if (!hadBefore.has(part.key)) {
      const position = parts.reduce((max, p) => Math.max(max, p.position), -1) + 1;
      const row: PartRecord = { id: next(), name, position, varied: part.varied, legacy: part.key, created_at };
      parts.push(row);
      ids.set(part.key, row.id);
    }
  }
  const partOf: PartOf = (key) => ids.get(key);
  return { parts, partOf };
}

function addTags(lib: LibraryRows, given: readonly Cuisine[], added: readonly Cuisine[], mixed: boolean, created_at: string) {
  const next = numbering(lib.tagGroups, lib.lastId);
  const tagGroups = [...lib.tagGroups];
  const idOf = new Map<string, number>();
  const groupOf = new Map<ConvertedTagGroupKey, number>();
  for (const key of GROUP_KEYS) {
    const wanted = [...new Set(added.flatMap((c) => valuesOf(c, key, mixed)))];
    if (wanted.length === 0) continue;
    const before = new Set(given.flatMap((c) => valuesOf(c, key, true)));
    const at = tagGroups.findIndex((g) => g.legacy === key);
    if (at < 0 && before.size > 0 && lib.tagGroups.length > 0) continue; // deleted
    // Its own word for a starting value, unless a cuisine beside it uses the starting one.
    const wordOf = (value: string) => {
      const words = new Set([...given, ...added].filter((c) => valuesOf(c, key, mixed).includes(value)).map((c) => (key === 'regional' ? undefined : c.tags[key]?.words?.[value]) ?? value));
      return words.size === 1 ? [...words][0] : value;
    };
    const starting = convertedValueIds(key);
    const { name, multiple } = GROUPS[key];
    const onlyRegions = !mixed && added[0].regions !== undefined;
    const group: TagGroupRecord = at >= 0 ? tagGroups[at] : {
      id: next(), name: key === 'regional' && onlyRegions ? 'Region' : name, position: tagGroups.reduce((max, g) => Math.max(max, g.position), -1) + 1, multiple, values: [], legacy: key, created_at,
    };
    const values: TagValue[] = [...group.values];
    const unplaced: string[] = [];
    for (const value of wanted) {
      const id = starting.get(value);
      const here = id === undefined ? values.find((v) => sameName(v.name, value)) : values.find((v) => v.id === id);
      if (here) idOf.set(`${key}:${value}`, here.id);
      else if (at >= 0 && before.has(value)) continue; // deleted
      else if (id === undefined) unplaced.push(value);
      else {
        values.push({ id, name: wordOf(value) });
        idOf.set(`${key}:${value}`, id);
      }
    }
    if (at < 0) values.sort((a, b) => a.id - b.id);
    const first = nextTagValueId({ ...group, values });
    unplaced.forEach((value, i) => {
      values.push({ id: first + i, name: value });
      idOf.set(`${key}:${value}`, first + i);
    });
    groupOf.set(key, group.id);
    const grown = values.length > group.values.length ? { ...group, values, ...(unplaced.length > 0 && { next_value_id: first + unplaced.length }) } : group;
    if (at >= 0) tagGroups[at] = grown;
    else tagGroups.push(grown);
  }
  const tagsOf = (cuisine: Cuisine, dish: CuisineDish): Record<number, number[]> => {
    // Regions of its own, and the cuisine itself where it is one among others.
    const regional = [...(dish.regions ?? []), ...regionsOf(cuisine, mixed).filter((r) => r === cuisine.region)];
    const names: Record<ConvertedTagGroupKey, readonly string[]> = { dietary: dish.diet, protein: dish.protein === undefined ? [] : [dish.protein], regional, occasion: dish.occasions ?? [] };
    return Object.fromEntries([...groupOf].map(([key, id]) => [id, names[key].flatMap((n) => idOf.get(`${key}:${n}`) ?? [])]));
  };
  return { tagGroups, tagsOf };
}

function addCategories(lib: LibraryRows, added: readonly Cuisine[], partOf: PartOf, created_at: string) {
  const next = numbering(lib.categories, lib.lastId);
  const categories = [...lib.categories];
  const ids = new Map<string, number>();
  for (const cuisine of added) {
    for (const { part, name } of cuisine.categories) {
      const part_id = partOf(part);
      if (part_id === undefined || !cuisine.dishes.some((d) => d.part === part && d.category === name)) continue;
      const here = categories.find((c) => c.part_id === part_id && sameName(c.name, name));
      const id = here?.id ?? next();
      if (!here) categories.push({ id, name, part_id, created_at });
      ids.set(`${part}:${name}`, id);
    }
  }
  const categoryOf: CategoryOf = (part, name) => ids.get(`${part}:${name}`) ?? categories.find((c) => c.part_id === partOf(part) && sameName(c.name, name))?.id;
  return { categories, categoryOf };
}

interface Made {
  parts: readonly PartRecord[];
  categories: readonly CategoryRecord[];
  made: readonly { dish: CuisineDish; row: ComponentRecord }[];
  partOf: PartOf;
  categoryOf: CategoryOf;
}

/** The rules that come with what was added, and the default rules that change with the parts. */
function startingRules(lib: LibraryRows, all: readonly Cuisine[], added: readonly Cuisine[], { parts, categories, made, partOf, categoryOf }: Made): { changed: Map<number, RuleRecord>; fresh: NewRule[] } {
  const isNew = lib.cuisines.length === 0;
  const stock = defaultRules(parts, EXTRA_LIMITS);
  const before = new Map(defaultRules(lib.parts).map((r) => [r.default_key, r.spec]));
  const changed = new Map<number, RuleRecord>();
  for (const rule of lib.rules) {
    const [was, now] = [before.get(rule.default_key ?? ''), stock.find((r) => r.default_key === rule.default_key)];
    if (was && now && sameSpec(rule.spec, was) && !sameSpec(was, now.spec)) changed.set(rule.id, { ...rule, spec: now.spec });
  }
  const newParts = isNew ? parts : parts.filter((p) => !lib.parts.includes(p));
  const newCategories = new Set(categories.filter((c) => !lib.categories.includes(c)).map((c) => c.id));
  const dishes = (key: StartingPartKey, names: readonly string[]) => made.filter((m) => m.dish.part === key && names.includes(m.dish.name)).map((m) => m.row.id);
  /** Categories whose meals are not said yet: two cuisines may share one. */
  const unsaid = new Set(newCategories);
  const onlyAt = (meals: readonly string[]) => `${listWords(meals)} only`;

  return {
    changed,
    fresh: [
      ...stock.filter((r) => isNew || !before.has(r.default_key)),
      ...capRules(newParts),
      ...keptApart(all, parts, newParts, newCategories, categories),
      ...added.flatMap((c): NewRule[] => {
        const own = c.categoryMeals ?? c.categories.flatMap(({ part, name, label, usual }) =>
          (part === mainPart(c).key && usual?.length ? [{ category: name, name: `${label ?? name} only at ${listWords(usual)}`, meals: usual }] : []));
        return own.flatMap(({ category, name, meals }) => {
          const id = categoryOf(mainPart(c).key, category);
          if (id === undefined || !unsaid.delete(id)) return [];
          return [{ name, setup_key: mealSetupKey(id), spec: { template: 'allowed_meals', params: { match: is('category', id), meals: [...meals], strength: 'must' } } } satisfies NewRule];
        });
      }),
      ...made.flatMap(({ dish, row }): NewRule[] => (dish.meals && dish.meals.length < MEALS.length
        ? [{ name: `${dish.name}: ${onlyAt(dish.meals)}`, spec: { template: 'allowed_meals', params: { match: is('id', row.id), meals: [...dish.meals], strength: 'must' } } }] : [])),
      // Rules a dish owns, edited on its form. Going with nothing means it is never planned by itself.
      ...made.flatMap(({ dish, row }): NewRule[] => {
        const pairs = dish.goesWith?.flatMap((name) => categoryOf(mainPart(all[0]).key, name) ?? []);
        const brought = dish.comesWith ? dishes(dish.comesWith.part, dish.comesWith.dishes) : [];
        const bringsInto = dish.comesWith && partOf(dish.comesWith.part);
        // One name in two parts below the first (Sambar is a curry and an extra): a meal holds one or the other.
        const place = parts.findIndex((p) => p.id === row.part_id);
        const twins = made.filter((m) => m.dish.name === dish.name && parts.slice(1, Math.max(place, 1)).some((p) => p.id === m.row.part_id));
        return [
          ...(pairs ? [pairs.length ? pairingRule(row, pairs, parts) : exclusionRule(row)] : []),
          // Usually, so a household that never wants any of them does not get a week with a broken rule.
          ...(brought.length && bringsInto !== undefined ? [linkRule(row, { mode: 'comes', target: { part: bringsInto, kind: 'dish' }, values: brought, strength: 'usually' }, parts)] : []),
          ...twins.map((t) => linkRule(row, { mode: 'never', target: { part: t.row.part_id, kind: 'dish' }, values: [t.row.id] }, parts)),
          ...(dish.days && dish.days.length < DAYS.length ? [dayRule(row, dish.days)] : []),
        ];
      }),
    ],
  };
}

/**
 * Keeps a side away from the main dishes of cuisines that do not have it: no curry with pasta. Written as what does not
 * go together, so a category the person makes is free to take any side, and about nothing but new parts and categories.
 */
function keptApart(all: readonly Cuisine[], parts: readonly PartRecord[], newParts: readonly PartRecord[], newCategories: ReadonlySet<number>, categories: readonly CategoryRecord[]): NewRule[] {
  const mains = categories.filter((c) => c.part_id === parts[0]?.id).map((c) => ({
    id: c.id,
    cuisines: all.filter((x) => x.categories.some((k) => k.part === mainPart(x).key && sameName(k.name, c.name))),
  })).filter((c) => c.cuisines.length > 0);
  return parts.slice(1).filter((p) => p.varied && p.legacy).flatMap((part): NewRule[] => {
    const apart = mains.filter((c) => (newParts.includes(part) || newCategories.has(c.id)) && !c.cuisines.some((x) => x.parts.some((p) => p.key === part.legacy)));
    if (apart.length === 0) return [];
    const labels = [...new Set(apart.flatMap((c) => c.cuisines.map((x) => x.label)))];
    return [{
      name: `No ${singularNoun(part.name)} with ${listWords(labels, 'or')} dishes`,
      spec: { template: 'avoid_with', params: { match: is('part', part.id), with: oneOf('category', apart.map((c) => c.id)), strength: 'must' } },
    }];
  });
}
