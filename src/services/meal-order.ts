// The order a meal's dishes are shown and listed in: part by part in meal order, then the rest.
import type { PlanSlot } from '@/types/plan';

/** The meal's parts, in meal order (by position). */
type Parts = readonly { id: number }[];

/**
 * A meal's dishes part by part, in the order of `parts`, with `[]` for a part the meal holds nothing in. `other` holds
 * the dishes stored under a part that is not in `parts` (a part deleted since), by part id.
 */
export function mealRows(slot: PlanSlot, parts: Parts): { rows: { part: number; ids: number[] }[]; other: number[] } {
  const listed = new Set(parts.map((p) => p.id));
  const rows = parts.map((p) => ({ part: p.id, ids: slot.parts[p.id] ?? [] }));
  const other = Object.keys(slot.parts).map(Number).filter((k) => !listed.has(k)).sort((a, b) => a - b).flatMap((k) => slot.parts[k]);
  return { rows, other };
}

/** Every dish of a meal, part by part in meal order, then those of parts not in `parts`. */
export function mealDishIds(slot: PlanSlot, parts: Parts): number[] {
  const { rows, other } = mealRows(slot, parts);
  return [...rows.flatMap((r) => r.ids), ...other];
}
