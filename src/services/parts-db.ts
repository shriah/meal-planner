import { db } from '@/db/client';
import { convertDish, LEGACY_FIELDS, legacyFields } from '@/db/parts';
import { loadConvertLookup } from '@/db/parts-store';
import { CURRY_CATEGORIES, type ComponentRecord } from '@/types/component';
import type { PartRecord } from '@/types/part';
import type { TagGroupRecord } from '@/types/tags';

export async function getParts(): Promise<PartRecord[]> {
  return (await db.parts.toArray()).sort((a, b) => a.position - b.position);
}

export async function getTagGroups(): Promise<TagGroupRecord[]> {
  return (await db.tag_groups.toArray()).sort((a, b) => a.position - b.position);
}

const NEW_FIELDS = ['part_id', 'category_id', 'tags'] as const;

/** Values compared as stored: `null` and absent are the same. */
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * For a dish written by an old caller (old fields only): its `part_id`, `category_id` and `tags` from its old fields,
 * where they differ from what `dish` holds, ready to merge into a write. A curry whose curry type has no Curry category
 * yet gets one. Runs inside a transaction that includes `db.parts`, `db.tag_groups` and `db.categories`.
 */
export async function convertedChanges(dish: ComponentRecord): Promise<Partial<ComponentRecord>> {
  const lookup = await loadConvertLookup();
  if (dish.componentType === 'curry' && dish.curry_category && CURRY_CATEGORIES.includes(dish.curry_category) && !lookup.curryCategory.has(dish.curry_category)) {
    const id = (await db.categories.add({
      kind: 'curry',
      name: dish.curry_category,
      part_id: lookup.parts.curry,
      created_at: new Date().toISOString(),
    })) as number;
    lookup.curryCategory.set(dish.curry_category, id);
    (lookup.knownCategories as Set<number>).add(id);
  }
  const converted = convertDish(dish, lookup);
  const changes: Record<string, unknown> = {};
  for (const key of NEW_FIELDS) {
    if (JSON.stringify(converted[key] ?? undefined) !== JSON.stringify(dish[key] ?? undefined)) changes[key] = converted[key];
  }
  return changes as Partial<ComponentRecord>;
}

/**
 * The old fields of `dish` (`componentType`, the three category fields, the four tag arrays, `base_type` and
 * `extra_category`), derived from its part, category and tags, where they differ from what `dish` holds; ready to merge
 * into a write (an `undefined` value clears the field). Runs inside a transaction that includes `db.parts`,
 * `db.tag_groups` and `db.categories`.
 */
export async function derivedChanges(dish: ComponentRecord): Promise<Partial<ComponentRecord>> {
  const [parts, categories, tagGroups] = await Promise.all([db.parts.toArray(), db.categories.toArray(), db.tag_groups.toArray()]);
  const derived = legacyFields(dish, { parts, categories, tagGroups });
  const changes: Record<string, unknown> = {};
  for (const key of LEGACY_FIELDS) if (!same(derived[key], dish[key])) changes[key] = derived[key];
  return changes as Partial<ComponentRecord>;
}

/** Whether an edit changes the dish's part, category or tags; an edit that does not must not rewrite its old fields. */
export function changesDerivationSources(stored: ComponentRecord, after: ComponentRecord): boolean {
  return NEW_FIELDS.some((key) => !same(stored[key], after[key]));
}

const OLD_SOURCES = [
  'componentType', 'base_category_id', 'extra_category_id', 'curry_category',
  'dietary_tags', 'protein_tag', 'regional_tags', 'occasion_tags',
] as const;

/** Whether a write comes from an old caller: it sets old fields and none of `part_id`, `category_id`, `tags`. */
export function isOldWrite(changes: Partial<ComponentRecord>): boolean {
  return !NEW_FIELDS.some((key) => key in changes) && OLD_SOURCES.some((key) => key in changes);
}

/** Whether an old caller's edit changes any old field the part, category and tags come from. */
export function changesOldFields(stored: ComponentRecord, after: ComponentRecord): boolean {
  return OLD_SOURCES.some((key) => !same(stored[key], after[key]));
}

/**
 * What to write with `changes` to the dish `stored` (absent for a new dish), besides `changes` itself:
 * - an old caller's write (old fields only) that changes them is converted to a part, category and tags first;
 * - the old fields are then derived from the part, category and tags, when those changed.
 * A write that changes none of them adds nothing. Runs inside a transaction that includes `db.parts`, `db.tag_groups`
 * and `db.categories`.
 */
export async function dishWrite(stored: ComponentRecord | undefined, changes: Partial<ComponentRecord>): Promise<Partial<ComponentRecord>> {
  let after = { ...stored, ...changes } as ComponentRecord;
  let converted: Partial<ComponentRecord> = {};
  if (isOldWrite(changes) && (!stored || changesOldFields(stored, after))) {
    converted = await convertedChanges(after);
    after = { ...after, ...converted };
  }
  const derived = !stored || changesDerivationSources(stored, after) ? await derivedChanges(after) : {};
  return { ...converted, ...derived };
}
