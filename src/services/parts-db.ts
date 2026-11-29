import { db } from '@/db/client';
import type { PartRecord } from '@/types/part';
import type { TagGroupRecord } from '@/types/tags';

export async function getParts(): Promise<PartRecord[]> {
  return (await db.parts.toArray()).sort((a, b) => a.position - b.position);
}

export async function getTagGroups(): Promise<TagGroupRecord[]> {
  return (await db.tag_groups.toArray()).sort((a, b) => a.position - b.position);
}
