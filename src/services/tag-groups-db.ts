import { db } from '@/db/client';
import { nextTagValueId } from '@/db/parts';
import { cleanRules, previewCleanup, type CleanupDecision, type CleanupResult } from '@/services/rule-cleanup';
import type { TagGroupRecord } from '@/types/tags';

function validName(name: string, what: string, taken: readonly { id: number; name: string }[], selfId?: number): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error(`A ${what} needs a name`);
  const lower = trimmed.toLowerCase();
  if (taken.some((t) => t.id !== selfId && t.name.trim().toLowerCase() === lower)) {
    throw new Error(`There is already a ${what} called ${trimmed}`);
  }
  return trimmed;
}

/** Runs `edit` in one transaction over the tag groups, the dishes that hold their values and the rules that name them. */
const inTransaction = <T>(edit: () => Promise<T>) => db.transaction('rw', [db.tag_groups, db.components, db.parts, db.categories, db.rules, db.notices], edit);

const NONE: CleanupResult = { changed: [], removed: [], switchedOff: [] };

async function groupOf(id: number): Promise<TagGroupRecord> {
  const group = await db.tag_groups.get(id);
  if (!group) throw new Error('That tag group no longer exists');
  return group;
}

/** Takes `remove` out of the tags of the dishes that hold it, and nothing else: a dish that holds none of it is not written. */
async function removeFromDishes(groupId: number, remove: (valueId: number) => boolean, wholeGroup = false): Promise<void> {
  // A whole group goes from every dish that lists it, even with no value (each converted dish lists all four).
  const holds = (c: { tags?: Record<number, number[]> }) => (wholeGroup ? !!c.tags && groupId in c.tags : (c.tags?.[groupId] ?? []).some(remove));
  const holders = await db.components.filter(holds).toArray();
  for (const dish of holders) {
    const tags: Record<number, number[]> = { ...dish.tags };
    const kept = (tags[groupId] ?? []).filter((v) => !remove(v));
    if (kept.length > 0) tags[groupId] = kept;
    else delete tags[groupId];
    await db.components.update(dish.id, { tags });
  }
}

export async function addTagGroup({ name, multiple }: { name: string; multiple: boolean }): Promise<number> {
  return inTransaction(async () => {
    const groups = await db.tag_groups.toArray();
    const trimmed = validName(name, 'tag group', groups);
    const position = groups.reduce((max, g) => Math.max(max, g.position), -1) + 1;
    const group: Omit<TagGroupRecord, 'id'> = { name: trimmed, position, multiple, values: [], created_at: new Date().toISOString() };
    return (await db.tag_groups.add(group as TagGroupRecord)) as number;
  });
}

export async function renameTagGroup(id: number, name: string): Promise<void> {
  await inTransaction(async () => {
    await groupOf(id);
    await db.tag_groups.update(id, { name: validName(name, 'tag group', await db.tag_groups.toArray(), id) });
  });
}

/** Turning `multiple` off is refused while a dish holds two or more values of the group. */
export async function setTagGroupMultiple(id: number, multiple: boolean): Promise<void> {
  await inTransaction(async () => {
    const group = await groupOf(id);
    if (!multiple) {
      const dishes = await db.components.filter((c) => (c.tags?.[id]?.length ?? 0) > 1).count();
      if (dishes > 0) throw new Error(`${dishes} ${dishes === 1 ? 'dish has' : 'dishes have'} more than one ${group.name}`);
    }
    await db.tag_groups.update(id, { multiple });
  });
}

/** The rules deleting a tag group would stop to ask about. */
export const previewDeleteTagGroup = (id: number) => previewCleanup({ tagGroups: [id] });

/** Deletes a tag group, starting ones included, removes it from every dish, and cleans the rules that name any value of it. */
export async function deleteTagGroup(id: number, decisions?: Record<number, CleanupDecision>): Promise<CleanupResult> {
  return inTransaction(async () => {
    const group = await db.tag_groups.get(id);
    if (!group) return NONE;
    await removeFromDishes(id, () => true, true);
    const result = await cleanRules({ tagGroups: [id] }, decisions);
    await db.tag_groups.delete(id);
    return result;
  });
}

/** Adds a value to a group. Its id is never one a value of the group has had. */
export async function addTagValue(groupId: number, name: string): Promise<number> {
  return inTransaction(async () => {
    const group = await groupOf(groupId);
    const trimmed = validName(name, 'value', group.values);
    // Never an id a deleted value had: a rule or a converted old tag name could otherwise come back under it.
    const id = nextTagValueId(group);
    await db.tag_groups.update(groupId, { values: [...group.values, { id, name: trimmed }], next_value_id: id + 1 });
    return id;
  });
}

export async function renameTagValue(groupId: number, valueId: number, name: string): Promise<void> {
  await inTransaction(async () => {
    const group = await groupOf(groupId);
    if (!group.values.some((v) => v.id === valueId)) throw new Error('That value no longer exists');
    const trimmed = validName(name, 'value', group.values, valueId);
    await db.tag_groups.update(groupId, { values: group.values.map((v) => (v.id === valueId ? { ...v, name: trimmed } : v)) });
  });
}

/** The rules deleting a tag value would stop to ask about. */
export const previewDeleteTagValue = (group: number, value: number) => previewCleanup({ tags: [{ group, value }] });

/** Deletes a value (of a converted group too), removes it from the dishes that hold it, and cleans the rules that name it. */
export async function deleteTagValue(groupId: number, valueId: number, decisions?: Record<number, CleanupDecision>): Promise<CleanupResult> {
  return inTransaction(async () => {
    const group = await groupOf(groupId);
    await removeFromDishes(groupId, (v) => v === valueId);
    const result = await cleanRules({ tags: [{ group: groupId, value: valueId }] }, decisions);
    await db.tag_groups.update(groupId, { values: group.values.filter((v) => v.id !== valueId) });
    return result;
  });
}
