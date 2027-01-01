import { db } from '@/db/client';
import { isInitialised } from '@/db/app-state';
import { CONVERTED_PARTS, CONVERTED_TAG_GROUP_KEYS, CONVERTED_TAG_GROUPS } from '@/db/parts';
import type { ConvertedPartKey } from '@/types/part';
import type { PartRecord } from '@/types/part';
import type { TagGroupRecord } from '@/types/tags';

const partTypes = Object.keys(CONVERTED_PARTS) as ConvertedPartKey[];

const byPosition = <T extends { position: number }>(rows: T[]) => [...rows].sort((a, b) => a.position - b.position);

/**
 * Gives a database that was never started, without parts and dishes, the four Indian parts and tag groups and nothing else, for
 * tests that make their own dishes. Returns what it holds, sorted by position. It never writes the first-run flag.
 */
export async function ensurePartsAndTagGroups(): Promise<{ parts: PartRecord[]; tagGroups: TagGroupRecord[] }> {
  const created_at = new Date().toISOString();
  const parts = await db.parts.toArray();
  const tagGroups = await db.tag_groups.toArray();
  const initialised = await isInitialised();
  const isNew = !initialised && parts.length === 0 && (await db.components.count()) === 0;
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
