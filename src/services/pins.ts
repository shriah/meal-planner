// Turns the locked dishes of a plan into pins by part, so a re-plan keeps them and plans around them.
import type { MealChoices, PartPins, WeekPartPins } from '@/planner';
import type { ComponentRecord } from '@/types/component';
import type { DishLocks, MealKey, PlanSlot, WeeklyPlan } from '@/types/plan';
import { heldByLeftovers, leftoversOf, mealKey } from './leftovers';
import type { PairedSide, PlanningOptions } from './plan-generation';

type Dish = Pick<ComponentRecord, 'id' | 'part_id'>;
/** The library's parts, in meal order: the first holds the meal's one first dish. */
type Parts = readonly { id: number }[];

/** A dish picked by hand for a part. With `replacing`, it takes that dish's place; without, it is added to the part's locked dishes. */
export type MealPick = { part: number; id: number; replacing?: number };

/**
 * The meal as picked, plus only what the pick brings. `found` is a plan of the meal with its other parts free:
 * a dish counts when a pairing on the pick brings it, or on a dish the pick brought (chain through `by`). Dishes
 * the first dish or a freely chosen dish brought stay out, and the meal's other dishes stay as they were. A brought
 * dish takes the place of the dish in a part of `single` (parts that hold one dish a meal), and joins any other part.
 * A meal that held no dish in the `first` part (its parts were reordered since) takes the dish `found` chose there.
 */
export function settleMeal(picked: PlanSlot, pick: MealPick, found: PlanSlot, paired: PairedSide[], single: ReadonlySet<number>, first?: number): PlanSlot {
  const brought = new Set([pick.id]);
  const mine = paired.filter((p) => p.day === picked.day && p.meal === picked.meal_slot);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of mine) if (brought.has(p.by) && !brought.has(p.component)) { brought.add(p.component); grew = true; }
  }
  const parts: Record<number, number[]> = { ...picked.parts };
  for (const [key, ids] of Object.entries(found.parts)) {
    const part = Number(key);
    if (part === pick.part) continue;
    const had = picked.parts[part] ?? [];
    const add = ids.filter((id) => brought.has(id) && !had.includes(id));
    if (!add.length) continue;
    parts[part] = single.has(part) ? add.slice(0, 1) : [...had, ...add];
  }
  if (first !== undefined && first !== pick.part && !picked.parts[first]?.length && found.parts[first]?.length) {
    parts[first] = found.parts[first].slice(0, 1);
  }
  return { ...picked, parts };
}

/**
 * The meals decided by hand, for planning the week again: skipped once, or planned though a rule skips them. A meal a
 * rule skipped is not here, so it follows the rules as they are now.
 */
export function mealChoices(plan: WeeklyPlan): MealChoices {
  const out: MealChoices = {};
  for (const s of plan.slots) {
    if (s.skipped && s.skippedBy === undefined) out[mealKey(s)] = 'skip';
    else if (s.unskipped) out[mealKey(s)] = 'plan';
  }
  return out;
}

/** Every meal as the plan holds it, whatever the rules say now: for checking a plan, or changing one meal of it. */
export function mealsAsPlanned(plan: WeeklyPlan): MealChoices {
  return Object.fromEntries(plan.slots.map((s) => [mealKey(s), s.skipped ? 'skip' : 'plan']));
}

/** One meal pinned exactly as it is: every part, `[]` where it holds no dish. Part ids not in `parts` are left out. */
export function mealPins(s: PlanSlot, parts: Parts): PartPins {
  return Object.fromEntries(parts.map((p) => [p.id, [...(s.parts[p.id] ?? [])]]));
}

/**
 * The locked dishes of one meal, grouped by the part each dish is in now. A lock is dropped when its dish is gone
 * (or in no part of `parts`), or when it would be a second dish in the first part; the one listed first stays.
 */
function lockedByPart(ids: readonly number[], partOf: ReadonlyMap<number, number | undefined>, parts: Parts) {
  const known = new Set(parts.map((p) => p.id));
  const first = parts[0]?.id;
  const pins: Record<number, number[]> = {};
  let dropped = 0;
  for (const id of ids) {
    const part = partOf.get(id);
    if (part !== undefined && pins[part]?.includes(id)) continue; // listed twice: one lock
    if (part === undefined || !known.has(part) || (part === first && pins[part]?.length)) {
      dropped++;
      continue;
    }
    pins[part] = [...(pins[part] ?? []), id];
  }
  return { pins, dropped };
}

const partsOf = (dishes: readonly Dish[]) => new Map(dishes.map((d) => [d.id, d.part_id ?? undefined]));

/**
 * Pins for a re-plan: each meal's locked dishes, pinned in their parts (a pinned part is exactly its locked dishes).
 * Leftovers and the dishes they come from are pinned with them, after the locks; `dropped` counts locks only.
 */
export function pinsFromLocks(plan: WeeklyPlan, locks: DishLocks, dishes: readonly Dish[], parts: Parts): { pins: WeekPartPins; dropped: number } {
  const partOf = partsOf(dishes);
  const held = heldByLeftovers(plan);
  const pins: WeekPartPins = {};
  let dropped = 0;
  for (const s of plan.slots) {
    const key = mealKey(s);
    const mine = locks[key] ?? [];
    dropped += lockedByPart(mine, partOf, parts).dropped;
    const all = lockedByPart([...mine, ...(held[key] ?? [])], partOf, parts).pins;
    if (Object.keys(all).length) pins[key] = all;
  }
  return { pins, dropped };
}

/** Everything of a plan that planning the week again keeps: its locks, its leftovers and the meals decided by hand. */
export function keptChoices(plan: WeeklyPlan, locks: DishLocks, dishes: readonly Dish[], parts: Parts): Required<Pick<PlanningOptions, 'pins' | 'meals' | 'leftovers'>> {
  return { pins: pinsFromLocks(plan, locks, dishes, parts).pins, meals: mealChoices(plan), leftovers: leftoversOf(plan) };
}

/** The locks that can still be kept, as `pinsFromLocks` pins them: without those it counts as dropped. */
export function keptLocks(plan: WeeklyPlan, locks: DishLocks, dishes: readonly Dish[], parts: Parts): DishLocks {
  const partOf = partsOf(dishes);
  const out: DishLocks = {};
  for (const s of plan.slots) {
    const ids = Object.values(lockedByPart(locks[mealKey(s)] ?? [], partOf, parts).pins).flat();
    if (ids.length) out[mealKey(s)] = ids;
  }
  return out;
}

/**
 * Pins for re-planning one meal: every other meal is pinned exactly as it is, every part. In this meal the first part
 * (when the meal holds a dish there), the locked dishes and those held by leftovers are pinned; a dish picked by hand sets its part (in the
 * first part it takes the place of the dish there). The meal's other parts stay free.
 */
export function pinsForMeal(
  plan: WeeklyPlan, locks: DishLocks, dishes: readonly Dish[], parts: Parts, key: MealKey, pick?: MealPick,
): WeekPartPins {
  const pins: WeekPartPins = {};
  const first = parts[0]?.id;
  const locked = [...(locks[key] ?? []), ...(heldByLeftovers(plan)[key] ?? [])];
  for (const s of plan.slots) {
    if (mealKey(s) !== key) {
      pins[mealKey(s)] = mealPins(s, parts);
      continue;
    }
    const mine: Record<number, number[]> = { ...lockedByPart(locked, partsOf(dishes), parts).pins };
    // The meal's first-part dish is kept; a meal holding none there (its parts were reordered) has one chosen.
    if (first !== undefined && s.parts[first]?.length) mine[first] = [...s.parts[first]];
    if (pick) {
      const held = pick.part === first ? [] : (mine[pick.part] ?? []).filter((id) => id !== pick.replacing && id !== pick.id);
      mine[pick.part] = [...held, pick.id];
    }
    pins[key] = mine;
  }
  return pins;
}

/**
 * Pins for filling the place a dish left in one meal: every other meal is pinned exactly, and in this one each part that
 * still holds something. Its empty parts are free, for what the new dish brings.
 */
export function pinsAround(plan: WeeklyPlan, parts: Parts, key: MealKey): WeekPartPins {
  return Object.fromEntries(plan.slots.map((s) => {
    const pins = mealPins(s, parts);
    return [mealKey(s), mealKey(s) === key ? Object.fromEntries(Object.entries(pins).filter(([, ids]) => ids.length > 0)) : pins];
  }));
}
