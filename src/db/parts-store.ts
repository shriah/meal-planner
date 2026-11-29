import { db } from '@/db/client';
import { CONVERTED_PARTS, CONVERTED_TAG_GROUP_KEYS, CONVERTED_TAG_GROUPS, tagValueIds, type ConvertLookup } from '@/db/parts';
import { typePartIds } from '@/rules/legacy-parts';
import type { CurryCategory } from '@/types/component';
import type { ConvertedPartKey } from '@/types/part';
import type { PartRecord } from '@/types/part';
import type { TagGroupRecord } from '@/types/tags';

const partTypes = Object.keys(CONVERTED_PARTS) as ConvertedPartKey[];

const byPosition = <T extends { position: number }>(rows: T[]) => [...rows].sort((a, b) => a.position - b.position);

/**
 * The library's parts and tag groups, sorted by position. A new library (no parts and no dishes) is given the four
 * starting parts, and the four starting tag groups too when it has none. Nothing is ever created for a library that
 * has a part or a dish, so a starting part or group the user deleted stays deleted; a library whose dishes and parts
 * were all deleted is new again and gets the starting parts back (a library with no parts cannot plan).
 * Reads then one bulk add per table, so it runs inside a caller's transaction (which must include `db.parts`,
 * `db.tag_groups` and `db.components`), or on its own.
 */
export async function ensurePartsAndTagGroups(): Promise<{ parts: PartRecord[]; tagGroups: TagGroupRecord[] }> {
  const created_at = new Date().toISOString();
  const parts = await db.parts.toArray();
  const tagGroups = await db.tag_groups.toArray();
  const isNew = parts.length === 0 && (await db.components.count()) === 0;
  if (!isNew) return { parts: byPosition(parts), tagGroups: byPosition(tagGroups) };

  const newParts = partTypes.map((t) => ({ ...CONVERTED_PARTS[t], legacy: t, created_at }));
  const partIds = await db.parts.bulkAdd(newParts as PartRecord[], { allKeys: true });
  newParts.forEach((r, i) => parts.push({ ...r, id: Number(partIds[i]) }));

  if (tagGroups.length === 0) {
    const newGroups = CONVERTED_TAG_GROUP_KEYS.map((k) => {
      const { name, position, multiple, values } = CONVERTED_TAG_GROUPS[k];
      return { name, position, multiple, values: values.map((v, i) => ({ id: i + 1, name: v })), legacy: k, created_at };
    });
    const groupIds = await db.tag_groups.bulkAdd(newGroups as TagGroupRecord[], { allKeys: true });
    newGroups.forEach((r, i) => tagGroups.push({ ...r, id: Number(groupIds[i]) }));
  }
  return { parts: byPosition(parts), tagGroups: byPosition(tagGroups) };
}

/**
 * The lookup `convertDish` needs, built from stored data and matched by `legacy` (seed vocabulary: the seed is written
 * in the old terms). Undefined when the library lacks any of the four starting parts or tag groups. Runs inside a
 * transaction that includes `db.parts`, `db.tag_groups`, `db.components` and `db.categories`.
 */
export async function loadConvertLookup(): Promise<ConvertLookup | undefined> {
  const { parts, tagGroups } = await ensurePartsAndTagGroups();
  const partIds = typePartIds(parts);
  const groups = CONVERTED_TAG_GROUP_KEYS.map((k) => tagGroups.find((g) => g.legacy === k));
  if (!partIds || groups.some((g) => g === undefined)) return undefined;
  const categories = await db.categories.toArray();
  return {
    parts: partIds,
    // The Curry part's categories, by name (v29 stripped the curry kind they carried).
    curryCategory: new Map(categories.filter((c) => c.part_id === partIds.curry).map((c) => [c.name as CurryCategory, c.id])),
    knownCategories: new Set(categories.map((c) => c.id)),
    tagGroups: Object.fromEntries(
      CONVERTED_TAG_GROUP_KEYS.map((k, i) => [k, { id: groups[i]!.id, valueId: tagValueIds(k, groups[i]!.values) }]),
    ) as ConvertLookup['tagGroups'],
  };
}
