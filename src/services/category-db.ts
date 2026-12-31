import { db } from '@/db/client';
import { cleanRules, previewCleanup, type CleanupDecision, type CleanupResult } from '@/services/rule-cleanup';
import type { CategoryRecord } from '@/types/category';

/** The categories of one part, by name. */
export async function getCategoriesByPart(partId: number): Promise<CategoryRecord[]> {
  return db.categories.where('part_id').equals(partId).sortBy('name');
}

/** Every category, of every part, by name. */
export async function getAllCategories(): Promise<CategoryRecord[]> {
  return db.categories.orderBy('name').toArray();
}

/** Adds a category to a part. */
export async function addCategory(category: { part_id: number; name: string }): Promise<number> {
  return (await db.categories.add({
    name: category.name,
    part_id: category.part_id,
    created_at: new Date().toISOString(),
  })) as number;
}

export async function renameCategory(id: number, name: string): Promise<void> {
  await db.categories.update(id, { name });
}

/** The rules deleting a category would stop to ask about. */
export const previewDeleteCategory = (id: number) => previewCleanup({ categories: [id] });

/**
 * Delete a category: the dishes in it are left with no category (no other dish is written), and every rule that names
 * it is cleaned (`cleanRules`): the links dishes own lose it, other rules are rewritten or removed.
 */
export async function deleteCategory(id: number, decisions?: Record<number, CleanupDecision>): Promise<CleanupResult> {
  return db.transaction('rw', db.categories, db.components, db.rules, db.parts, db.notices, async () => {
    const category = await db.categories.get(id);
    if (!category) return { changed: [], removed: [], switchedOff: [] };

    // `category_id` never points at a deleted category.
    await db.components.filter((c) => c.category_id === id).modify((c) => { delete c.category_id; });
    const result = await cleanRules({ categories: [id] }, decisions);
    await db.categories.delete(id);
    return result;
  });
}
