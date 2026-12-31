// Leftovers: a dish of one meal eaten again at a later meal of the same week. The later meal lists it in `parts` like any
// dish and names the meal it was cooked for in `leftovers`.
import { MEALS, type LeftoverDishes } from '@/planner';
import type { DishLocks, MealKey, PlanSlot, WeeklyPlan } from '@/types/plan';
import { ALL_DAYS } from '@/types/plan';

export const mealKey = (s: Pick<PlanSlot, 'day' | 'meal_slot'>): MealKey => `${s.day}-${s.meal_slot}`;

/** "Tuesday lunch". */
export const mealName = (key: MealKey) => key.replace('-', ' ').replace(/^./, (c) => c.toUpperCase());

/** "Tue lunch", where there is little room. */
export const shortMealName = (key: MealKey) => mealName(key).replace(/^(...)\w*/, '$1');

/** The meals of a week in the order they are eaten. */
const WEEK: readonly MealKey[] = ALL_DAYS.flatMap((day) => MEALS.map((meal): MealKey => `${day}-${meal}`));
/** Whether a meal is the week's last, with none after it to have a dish again at. */
export const isLastMeal = (key: MealKey) => key === WEEK[WEEK.length - 1];
const isBefore = (a: MealKey, b: MealKey) => WEEK.indexOf(a) < WEEK.indexOf(b);

/** Every meal's leftovers: dish id to the meal it was cooked for. */
export type MealLeftovers = Partial<Record<MealKey, Record<number, MealKey>>>;

const holds = (s: PlanSlot | undefined, id: number) => !!s && Object.values(s.parts).some((ids) => ids.includes(id));
const entries = (s: PlanSlot) => Object.entries(s.leftovers ?? {}).map(([id, from]) => [Number(id), from] as const);

export function leftoversOf(plan: WeeklyPlan): MealLeftovers {
  return Object.fromEntries(plan.slots.flatMap((s) => (s.leftovers ? [[mealKey(s), s.leftovers]] : [])));
}

/** The leftovers as the planner reads them: dish ids by meal. */
export const leftoverDishes = (leftovers: MealLeftovers): LeftoverDishes =>
  Object.fromEntries(Object.entries(leftovers).map(([key, dishes]) => [key, Object.keys(dishes).map(Number)]));

/** The dishes planning again must keep because of leftovers: each leftover where it is eaten and where it is cooked. */
export function heldByLeftovers(plan: WeeklyPlan): DishLocks {
  const out: DishLocks = {};
  const hold = (key: MealKey, id: number) => { out[key] = [...new Set([...(out[key] ?? []), id])]; };
  for (const s of plan.slots) {
    for (const [id, from] of entries(s)) {
      hold(from, id);
      hold(mealKey(s), id);
    }
  }
  return out;
}

/** The meal's `leftovers` set to `next`, or taken away when there are none. */
function withLeftovers(slot: PlanSlot, next: Record<number, MealKey>): PlanSlot {
  const out: PlanSlot = { ...slot, leftovers: next };
  if (Object.keys(next).length === 0) delete out.leftovers;
  return out;
}

/** The plan's leftovers put back after planning, wherever the dish is still in its meal. */
export function markLeftovers(plan: WeeklyPlan, leftovers: MealLeftovers): WeeklyPlan {
  return settleLeftovers({ slots: plan.slots.map((s) => withLeftovers(s, leftovers[mealKey(s)] ?? {})) });
}

/**
 * The plan with no leftover that was never cooked. One whose dish left its meal is dropped. When the meal it was cooked for
 * no longer has the dish, the first meal it was left over for becomes the one it is cooked for, and the others are left over
 * from that. Every change to a plan goes through here. Meals that stay as they are keep their identity.
 */
export function settleLeftovers(plan: WeeklyPlan): WeeklyPlan {
  const slots = new Map(plan.slots.map((s) => [mealKey(s), s]));
  const isCooked = (key: MealKey, id: number) => holds(slots.get(key), id) && slots.get(key)?.leftovers?.[id] === undefined;
  /** By dish and the meal it was cooked for: the meal that cooks it instead. */
  const cookedInstead = new Map<string, MealKey>();
  const settled = new Map<MealKey, PlanSlot>();
  for (const key of WEEK) {
    const slot = slots.get(key);
    if (!slot?.leftovers) continue;
    const next: Record<number, MealKey> = {};
    for (const [id, from] of entries(slot)) {
      if (!holds(slot, id)) continue;
      const source = isBefore(from, key) && isCooked(from, id) ? from : cookedInstead.get(`${id}|${from}`);
      if (source) next[id] = source;
      else cookedInstead.set(`${id}|${from}`, key);
    }
    const same = Object.keys(next).length === entries(slot).length && entries(slot).every(([id, from]) => next[id] === from);
    if (!same) settled.set(key, withLeftovers(slot, next));
  }
  return settled.size ? { slots: plan.slots.map((s) => settled.get(mealKey(s)) ?? s) } : plan;
}

/** The later meals a dish of meal `key` is left over for, in the order they are eaten. */
export const eatenAgainAt = (plan: WeeklyPlan, key: MealKey, dishId: number): MealKey[] =>
  plan.slots.filter((s) => s.leftovers?.[dishId] === key).map(mealKey).sort((a, b) => WEEK.indexOf(a) - WEEK.indexOf(b));

/** A later meal a dish could be eaten again at. */
export interface LaterMeal {
  key: MealKey;
  /** Why the dish cannot go there: nothing is planned, `dish` is locked in its place, or it is left over there already. */
  blocked?: { why: 'skipped' | 'already' } | { why: 'locked'; dish: number };
  /** The dish it takes the place of, in a part that holds one. */
  replaces?: number;
  /** The meal has the dish planned fresh, so that becomes the leftover. */
  planned?: true;
}

/** The meals after `key` for having one of its dishes again in `part`, nearest first. `holdsOne`: the part takes one dish a meal. */
export function laterMeals(plan: WeeklyPlan, locks: DishLocks, key: MealKey, dishId: number, part: number, holdsOne: boolean): LaterMeal[] {
  const byKey = new Map(plan.slots.map((s) => [mealKey(s), s]));
  return WEEK.filter((later) => isBefore(key, later)).flatMap((later): LaterMeal[] => {
    const slot = byKey.get(later);
    if (!slot) return [];
    if (slot.skipped) return [{ key: later, blocked: { why: 'skipped' } }];
    if (slot.leftovers?.[dishId] !== undefined) return [{ key: later, blocked: { why: 'already' } }];
    if (holds(slot, dishId)) return [{ key: later, planned: true }];
    const there = holdsOne ? (slot.parts[part] ?? []) : [];
    const locked = there.find((id) => locks[later]?.includes(id));
    if (locked !== undefined) return [{ key: later, blocked: { why: 'locked', dish: locked } }];
    return [{ key: later, ...(there.length > 0 && { replaces: there[0] }) }];
  });
}
