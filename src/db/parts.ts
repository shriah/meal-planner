import type { OldCategory } from './old-category';
import {
  CURRY_CATEGORIES,
  DIETARY_TAGS,
  OCCASION_TAGS,
  PROTEIN_TAGS,
  REGIONAL_TAGS,
  type ComponentRecord,
  type CurryCategory,
} from '@/types/component';
import type { ConvertedPartKey, PartRecord } from '@/types/part';
import { OLD_DISH_KEYS, type OldDish } from './old-dish';
import { typePartIds } from '@/rules/legacy-parts';
import type { ConvertedTagGroupKey, TagGroupRecord, TagValue } from '@/types/tags';

/** Today's four component types as parts, in meal order. */
export const CONVERTED_PARTS: Record<ConvertedPartKey, Pick<PartRecord, 'name' | 'position' | 'varied'>> = {
  base: { name: 'Base', position: 0, varied: true },
  curry: { name: 'Curry', position: 1, varied: true },
  subzi: { name: 'Subzi', position: 2, varied: true },
  extra: { name: 'Extras', position: 3, varied: false },
};

export type LegacyParts = Record<ConvertedPartKey, number>;

/**
 * The part id of each component type, matched by `legacy` (never by name). Throws when one is missing, so it is only
 * for a library known to hold all four: the seed, the rule-case library and tests. Live code uses `typePartIds`.
 */
export function legacyPartIds(parts: readonly Pick<PartRecord, 'id' | 'legacy'>[]): LegacyParts {
  const ids = typePartIds(parts);
  if (ids) return ids;
  const missing = (Object.keys(CONVERTED_PARTS) as ConvertedPartKey[]).find((t) => !parts.some((p) => p.legacy === t))!;
  throw new Error(`no "${CONVERTED_PARTS[missing].name}" part`);
}

/**
 * Whether a part's categories are curry types: the part is the starting Curry part (by its stored `legacy` marker) and
 * has some. Until v29 this read the categories' stored kind, which `addCategory` gave every Curry-part category.
 */
export function areCurryTypes(part: Pick<PartRecord, 'legacy'> | undefined, categories: readonly unknown[]): boolean {
  return part?.legacy === 'curry' && categories.length > 0;
}

/** An old dish with the part, category and tags `convertDish` gave it. */
export type ConvertedDish = OldDish & { part_id: number; tags: Record<number, number[]> };

type ConvertedTagGroup = Pick<TagGroupRecord, 'name' | 'position' | 'multiple'> & { values: readonly string[] };

/** Today's tag arrays as groups. Value ids are 1..n within each group, in list order. */
export const CONVERTED_TAG_GROUPS: Record<ConvertedTagGroupKey, ConvertedTagGroup> = {
  dietary: { name: 'Dietary', position: 0, multiple: true, values: DIETARY_TAGS },
  protein: { name: 'Protein', position: 1, multiple: false, values: PROTEIN_TAGS },
  regional: { name: 'Region', position: 2, multiple: true, values: REGIONAL_TAGS },
  occasion: { name: 'Occasion', position: 3, multiple: true, values: OCCASION_TAGS },
};

export const CONVERTED_TAG_GROUP_KEYS = Object.keys(CONVERTED_TAG_GROUPS) as ConvertedTagGroupKey[];

export interface ConvertLookup {
  parts: Record<ConvertedPartKey, number>;
  /** Curry-part category id by stored curry type. */
  curryCategory: Map<CurryCategory, number>;
  /** Ids of categories that exist; an old category reference outside this set is dropped. */
  knownCategories: ReadonlySet<number>;
  tagGroups: Record<ConvertedTagGroupKey, { id: number; valueId: Map<string, number> }>;
}

export interface ConvertIds {
  parts: Record<ConvertedPartKey, number>;
  tagGroups: Record<ConvertedTagGroupKey, number>;
}

/** Value-id map for a converted group: value name -> 1-based position in the list. */
export function convertedValueIds(key: ConvertedTagGroupKey): Map<string, number> {
  return new Map(CONVERTED_TAG_GROUPS[key].values.map((name, i) => [name, i + 1]));
}

/**
 * A starting tag value of a converted group as a rule names it (`"<group>:<value>"`): the group found by its `legacy`
 * marker and the value by its place in the old list, so renaming either is safe. Undefined when the library no longer has it.
 */
export function convertedTag(
  groups: readonly (Pick<TagGroupRecord, 'id' | 'legacy'> & { values: readonly { id: number }[] })[],
  key: ConvertedTagGroupKey,
  value: string,
): string | undefined {
  const group = groups.find((g) => g.legacy === key);
  const id = convertedValueIds(key).get(value);
  return group && id !== undefined && group.values.some((v) => v.id === id) ? `${group.id}:${id}` : undefined;
}

/**
 * The form a tag name is compared in: trimmed and lower-cased, as `validName` (tag-groups-db) compares value names, so
 * the upgrades never make a value the app would refuse as a duplicate. `tagValueIds` maps are keyed by it.
 */
export const tagNameKey = (name: string): string => name.trim().toLowerCase();

/**
 * Value id by name (keyed by `tagNameKey`) for a converted group, as the upgrades and the seed resolve an old tag name.
 * A name of the old list takes its position (the k-th entry is value k); any other name takes the id of the group's
 * stored value of that name (one an upgrade added for it, see `withTagValues`, or one the user made). The positional
 * map assumes the group's starting values were never renamed or reordered: a renamed starting value still answers to
 * its old name by position, and an old name is never matched to a different stored value that happens to carry it.
 * Names differing only in case or surrounding spaces are one value, so a rule saying `Keto` matches dishes tagged
 * `keto`, where the old engine compared names exactly.
 */
export function tagValueIds(key: ConvertedTagGroupKey, values: readonly TagValue[]): Map<string, number> {
  return new Map([...values.map((v) => [tagNameKey(v.name), v.id] as const), ...convertedValueIds(key)]);
}

/**
 * The id a value added to `group` gets: never one a value of the group has had (`next_value_id`, read as 0 when
 * absent), never one a stored value holds, and, in a converted group, never one of the old list's positions, so an
 * old name can never come back as a different value.
 */
export function nextTagValueId(group: Pick<TagGroupRecord, 'values' | 'next_value_id' | 'legacy'>): number {
  const converted = group.legacy ? CONVERTED_TAG_GROUPS[group.legacy].values.length + 1 : 0;
  return Math.max(group.next_value_id ?? 0, group.values.reduce((max, v) => Math.max(max, v.id), 0) + 1, converted);
}

/** A tag name an old rule or dish holds, with the converted group it belongs to. */
export interface TagName {
  key: ConvertedTagGroupKey;
  name: string;
}

const isOffList = (key: ConvertedTagGroupKey, name: unknown): name is string =>
  typeof name === 'string' && tagNameKey(name) !== '' && !convertedValueIds(key).has(tagNameKey(name));

/**
 * The names in a dish's old tag lists that are not in the old starting list of their group (compared by `tagNameKey`),
 * trimmed, in list order. An empty name is no name and is left out.
 */
export function offListDishNames(c: Pick<OldDish, 'dietary_tags' | 'protein_tag' | 'regional_tags' | 'occasion_tags'>): TagName[] {
  const lists: [ConvertedTagGroupKey, unknown][] = [
    ['dietary', c.dietary_tags], ['protein', c.protein_tag === undefined ? [] : [c.protein_tag]],
    ['regional', c.regional_tags], ['occasion', c.occasion_tags],
  ];
  return lists.flatMap(([key, list]) => (Array.isArray(list) ? list : []).filter((n) => isOffList(key, n)).map((name) => ({ key, name: name.trim() })));
}

/**
 * The converted groups that gain a value, each with every name of `names` it does not already answer to (by position
 * or by a stored value's name, `tagValueIds`, ignoring case and surrounding spaces) appended trimmed, in order, once (the
 * first spelling seen names it; an empty name adds nothing), under ids from `nextTagValueId`, and its
 * `next_value_id` moved past them. A group `names` adds nothing to is left out, so is a name whose group is not in
 * `groups` (a lost group is never made again). Pure: a second pass over the result adds nothing.
 */
export function withTagValues(groups: readonly TagGroupRecord[], names: readonly TagName[]): TagGroupRecord[] {
  const out: TagGroupRecord[] = [];
  for (const group of groups) {
    if (!group.legacy) continue;
    const known = tagValueIds(group.legacy, group.values);
    const added: TagValue[] = [];
    let next = nextTagValueId(group);
    for (const { key, name } of names) {
      const trimmed = name.trim();
      if (key !== group.legacy || !trimmed || known.has(tagNameKey(trimmed))) continue;
      known.set(tagNameKey(trimmed), next);
      added.push({ id: next, name: trimmed });
      next += 1;
    }
    if (added.length) out.push({ ...group, values: [...group.values, ...added], next_value_id: next });
  }
  return out;
}

function oldCategoryId(c: OldDish, lookup: ConvertLookup): number | undefined {
  switch (c.componentType) {
    case undefined: return c.category_id ?? undefined;
    case 'base': return c.base_category_id ?? undefined;
    case 'extra': return c.extra_category_id ?? undefined;
    case 'curry': return c.curry_category ? lookup.curryCategory.get(c.curry_category) : undefined;
    case 'subzi': return undefined;
  }
}

/**
 * Derives `part_id`, `category_id` and `tags` from the old fields. Pure; the old fields are kept (the upgrades v21 to
 * v27 read them; `storedDish` leaves them out). `category_id` is left absent (never null) when the dish has no
 * category or its reference is unknown.
 */
export function convertDish(c: OldDish, lookup: ConvertLookup): ConvertedDish {
  const rest = { ...c };
  delete rest.category_id;
  const categoryId = oldCategoryId(c, lookup);
  const ids = (key: ConvertedTagGroupKey, names: readonly string[]) =>
    names.flatMap((n) => (typeof n === 'string' ? lookup.tagGroups[key].valueId.get(tagNameKey(n)) ?? [] : []));
  const tags: Record<number, number[]> = {
    [lookup.tagGroups.dietary.id]: ids('dietary', c.dietary_tags ?? []),
    [lookup.tagGroups.protein.id]: ids('protein', c.protein_tag ? [c.protein_tag] : []),
    [lookup.tagGroups.regional.id]: ids('regional', c.regional_tags ?? []),
    [lookup.tagGroups.occasion.id]: ids('occasion', c.occasion_tags ?? []),
  };
  return {
    ...rest,
    // A dish with no type is already in a part of its own (one with no legacy); it keeps it.
    part_id: c.componentType ? lookup.parts[c.componentType] : (c.part_id as number),
    ...(categoryId !== undefined && lookup.knownCategories.has(categoryId) ? { category_id: categoryId } : {}),
    tags,
  };
}

/**
 * Converts a whole library. Categories get their part; curry types in use become new Curry categories
 * (returned without ids). Curries' `category_id` stays unset here: run `convertDish` again once the new
 * categories have ids.
 */
export function convertLibrary(
  input: { categories: OldCategory[]; components: OldDish[] },
  ids: ConvertIds,
): { newCategories: Omit<OldCategory, 'id'>[]; categories: OldCategory[]; components: ConvertedDish[] } {
  const partOfKind = { base: ids.parts.base, extra: ids.parts.extra, curry: ids.parts.curry };
  const categories = input.categories.map((c) => ({ ...c, part_id: c.kind ? partOfKind[c.kind] : c.part_id }));
  const used = new Set(input.components.flatMap((c) => (c.componentType === 'curry' && c.curry_category ? [c.curry_category] : [])));
  const created_at = new Date().toISOString();
  const newCategories = CURRY_CATEGORIES.filter((name) => used.has(name)).map((name) => ({
    kind: 'curry' as const,
    name,
    part_id: ids.parts.curry,
    created_at,
  }));
  const lookup: ConvertLookup = {
    parts: ids.parts,
    curryCategory: new Map(),
    knownCategories: new Set(categories.map((c) => c.id)),
    tagGroups: Object.fromEntries(
      CONVERTED_TAG_GROUP_KEYS.map((k) => [k, { id: ids.tagGroups[k], valueId: convertedValueIds(k) }]),
    ) as ConvertLookup['tagGroups'],
  };
  return { newCategories, categories, components: input.components.map((c) => convertDish(c, lookup)) };
}

/**
 * A converted dish as stored since v28: its part, category and tags, without the old fields. A dish not yet stored
 * (no id) stays without one, for the database to give it.
 */
export function storedDish(c: Omit<ConvertedDish, 'id'> & { id?: number }): ComponentRecord {
  return {
    ...(c.id !== undefined && { id: c.id }),
    name: c.name,
    part_id: c.part_id,
    ...(c.category_id !== undefined && { category_id: c.category_id }),
    tags: c.tags,
    ...(c.frequency !== undefined && { frequency: c.frequency }),
    ...(c.notes !== undefined && { notes: c.notes }),
    created_at: c.created_at,
  } as ComponentRecord;
}

/** Each converted group's id, value ids by name (`tagValueIds`, keyed by `tagNameKey`) and whether a dish may hold several of its values. */
export type TagValueGroups = Partial<Record<ConvertedTagGroupKey, { id: number; valueId: ReadonlyMap<string, number>; multiple?: boolean }>>;

/**
 * A dish's stored tags with the off-list names of its old lists added (v21 dropped them): only names outside the old
 * list, so a starting value the user took off the dish is never put back, and only ids not already there. A group of
 * one value per dish (`multiple` false, as Protein starts) gains one only while the dish has none. The input is never
 * changed; the same object comes back when nothing is added.
 */
function withOffListTags(c: OldDish, tags: Record<number, number[]>, groups: TagValueGroups | undefined): Record<number, number[]> {
  let out = tags;
  for (const { key, name } of offListDishNames(c)) {
    const group = groups?.[key];
    const id = group?.valueId.get(tagNameKey(name));
    if (!group || id === undefined) continue;
    const held = out[group.id] ?? [];
    const multiple = group.multiple ?? CONVERTED_TAG_GROUPS[key].multiple;
    if (held.includes(id) || (!multiple && held.length > 0)) continue;
    out = { ...out, [group.id]: [...held, id] };
  }
  return out;
}

/**
 * Upgrade v28's rows: each dish that still holds an old field, without them. A dish missing its part or tags gets
 * them from its old fields first (as v25 did), and a dish still in its type's part with no `category_id` gets the
 * category its old fields name; `part_id`, `category_id` and `tags` are only filled in, never overwritten, except that
 * a dish with tags gains the values of its old lists' off-list names (`withOffListTags`, ids from `groups`). A dish that
 * cannot be given a part or tags (no `lookup`, or a type that is not a converted part) is left out, so it stays exactly
 * as it was; so is a dish that holds no old field. Every other field a row holds is kept. Pure: running it over its
 * own output returns nothing to write.
 */
export function withoutOldFields(
  rows: readonly OldDish[],
  lookup: ConvertLookup | undefined,
  groups: TagValueGroups | undefined = lookup?.tagGroups,
): Record<string, unknown>[] {
  return rows.flatMap((c) => {
    if (!OLD_DISH_KEYS.some((k) => k in c)) return [];
    const converted = lookup && c.componentType !== undefined && c.componentType in lookup.parts ? convertDish(c, lookup) : undefined;
    const part_id = c.part_id ?? converted?.part_id;
    const tags = c.tags ? withOffListTags(c, c.tags, groups) : converted?.tags;
    if (part_id == null || tags == null) return [];
    // A category the old fields name is the dish's only while it is still in its type's part.
    const category = c.category_id === undefined && converted?.category_id !== undefined && converted.part_id === part_id
      ? { category_id: converted.category_id } : {};
    const kept: Record<string, unknown> = { ...c, part_id, ...category, tags };
    for (const k of OLD_DISH_KEYS) delete kept[k];
    return [kept];
  });
}

/**
 * The v29 row step: each category that still carries the `kind` of a starting part loses it, as the part it belongs to
 * (`part_id`) says the same. A category without a part keeps its kind (it is all that says where it belongs) and, like
 * one with no kind, is not returned. Pure and idempotent: its own output gives nothing.
 */
export function withoutCategoryKind(rows: readonly OldCategory[]): Record<string, unknown>[] {
  return rows.flatMap((c) => {
    if (!('kind' in c) || c.part_id == null) return [];
    const kept: Record<string, unknown> = { ...c };
    delete kept.kind;
    return [kept];
  });
}
