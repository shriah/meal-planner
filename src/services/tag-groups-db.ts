import { db } from '@/db/client';
import { CONVERTED_TAG_GROUPS } from '@/db/parts';
import type { ComponentRecord } from '@/types/component';
import type { TagGroupRecord } from '@/types/tags';
import { dishWrite } from './parts-db';

function validName(name: string, what: string, taken: readonly { id: number; name: string }[], selfId?: number): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error(`A ${what} needs a name`);
  const lower = trimmed.toLowerCase();
  if (taken.some((t) => t.id !== selfId && t.name.trim().toLowerCase() === lower)) {
    throw new Error(`There is already a ${what} called ${trimmed}`);
  }
  return trimmed;
}

/** Runs `edit` in one transaction over the tag groups and the dishes that hold their values. */
const inTransaction = <T>(edit: () => Promise<T>) => db.transaction('rw', db.tag_groups, db.components, db.parts, db.categories, edit);

async function groupOf(id: number): Promise<TagGroupRecord> {
  const group = await db.tag_groups.get(id);
  if (!group) throw new Error('That tag group no longer exists');
  return group;
}

/**
 * Takes `remove` out of the tags of the dishes that hold it, and nothing else: a dish that holds none of it is not
 * written. The old tag fields are derived again, so a removed converted value leaves them too.
 */
async function removeFromDishes(groupId: number, remove: (valueId: number) => boolean): Promise<void> {
  const holders = await db.components.filter((c) => (c.tags?.[groupId] ?? []).some(remove)).toArray();
  for (const dish of holders) {
    const tags: Record<number, number[]> = { ...dish.tags };
    const kept = (tags[groupId] ?? []).filter((v) => !remove(v));
    if (kept.length > 0) tags[groupId] = kept;
    else delete tags[groupId];
    const changes: Partial<ComponentRecord> = { tags };
    await db.components.update(dish.id, { ...changes, ...(await dishWrite(dish, changes)) });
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

/** Why a tag group can't be deleted, or undefined when it can. The Tag groups manager shows the same text on the disabled button. */
export function deleteRefusal(group: Pick<TagGroupRecord, 'name' | 'legacy'>): string | undefined {
  return group.legacy ? `${group.name} is built in and can't be deleted yet` : undefined;
}

/** Deletes a user-made tag group and removes it from every dish. */
export async function deleteTagGroup(id: number): Promise<void> {
  await inTransaction(async () => {
    const group = await db.tag_groups.get(id);
    if (!group) return;
    const refusal = deleteRefusal(group);
    if (refusal) throw new Error(refusal);
    await removeFromDishes(id, () => true);
    await db.tag_groups.delete(id);
  });
}

/** Adds a value to a group. Its id is never one a value of the group has had. */
export async function addTagValue(groupId: number, name: string): Promise<number> {
  return inTransaction(async () => {
    const group = await groupOf(groupId);
    const trimmed = validName(name, 'value', group.values);
    // Never an id a deleted value had: a rule or a converted old tag name could otherwise come back under it.
    const converted = group.legacy ? CONVERTED_TAG_GROUPS[group.legacy].values.length + 1 : 0;
    const id = Math.max(group.next_value_id ?? 0, group.values.reduce((max, v) => Math.max(max, v.id), 0) + 1, converted);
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

/** Deletes a value (of a converted group too) and removes it from the dishes that hold it. */
export async function deleteTagValue(groupId: number, valueId: number): Promise<void> {
  await inTransaction(async () => {
    const group = await groupOf(groupId);
    await removeFromDishes(groupId, (v) => v === valueId);
    await db.tag_groups.update(groupId, { values: group.values.filter((v) => v.id !== valueId) });
  });
}
