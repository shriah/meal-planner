import { addCuisines, type LibraryRows } from '@/cuisines/add-cuisines';
import type { SetupLibrary } from './questions';

/** The library setup asks about: the stored one with the dishes of the cuisines chosen just now, which are not stored yet. */
export function setupLibrary(stored: LibraryRows, chosen: readonly string[] = []): SetupLibrary {
  const { dishes, categories, parts, tagGroups, rules } = addCuisines(stored, chosen, new Date().toISOString());
  const added = <T extends { id: number }>(rows: readonly T[], before: readonly T[]) => new Set(rows.filter((r) => !before.includes(r)).map((r) => r.id));
  return { dishes, categories, parts, tagGroups, rules, cuisines: stored.cuisines, added: { categories: added(categories, stored.categories), parts: added(parts, stored.parts) } };
}
