// Converts between today's stored meal shape (base/curry/subzi/extras) and meals by part.
import type { LegacyParts } from '@/db/parts';
import type { CountConstraint, PartPins, PartSlot, PlannerPart, WeekPartPins } from '@/planner';
import type { Day, Meal } from '@/planner';
import type { LegacyPlanSlot, LegacyWeeklyPlan, WeeklyPlan } from '@/types/plan';
import { upgradeSlot } from '@/db/plan-upgrade';

/**
 * Built-in caps that hold the Curry and Subzi parts to one dish per meal whatever the user's rules say, since a stored
 * plan holds one dish in each (`toLegacySlot`). Every app path that plans and stores or reads plans in today's shape
 * adds them, until storage holds part slots. The Base part, the first, holds one dish already.
 */
export function legacySlotCaps(parts: readonly PlannerPart[], legacy: LegacyParts): CountConstraint[] {
  return (['curry', 'subzi'] as const).map((type) => {
    const part = parts.find((p) => p.id === legacy[type]);
    return {
      kind: 'count', id: `builtin:one-${type}-stored`, label: `A stored meal holds one ${part?.name.toLowerCase() ?? type}`,
      origin: 'builtin', select: { field: 'part', op: 'eq', value: legacy[type] }, groupBy: 'slot', bounds: { hardMax: 1 },
    };
  });
}

/** A legacy slot holds one dish in Base, Curry and Subzi and many extras. Throws when a part slot does not fit. */
export function toLegacySlot(s: PartSlot, legacy: LegacyParts): LegacyPlanSlot {
  const one = (partId: number, required: boolean): number | undefined => {
    const ids = s.parts[partId] ?? [];
    if (ids.length > 1) throw new Error(`a legacy slot holds one dish in part ${partId}, got ${ids.length}`);
    if (required && ids.length === 0) throw new Error(`part ${partId} of ${s.day}-${s.meal_slot} is empty`);
    return ids[0];
  };
  const curry = one(legacy.curry, false);
  const subzi = one(legacy.subzi, false);
  return {
    day: s.day,
    meal_slot: s.meal_slot,
    base_id: one(legacy.base, true) as number,
    ...(curry !== undefined ? { curry_id: curry } : {}),
    ...(subzi !== undefined ? { subzi_id: subzi } : {}),
    extra_ids: [...(s.parts[legacy.extra] ?? [])],
  };
}

export function fromLegacySlot(s: LegacyPlanSlot, legacy: LegacyParts): PartSlot {
  return upgradeSlot(s, legacy);
}

/** A legacy week by part. For screens that still hold legacy meals when they call services that read plans by part. */
export const toPartPlan = (plan: LegacyWeeklyPlan, legacy: LegacyParts): WeeklyPlan => ({ slots: plan.slots.map((s) => fromLegacySlot(s, legacy)) });

/** A week by part as legacy meals (see `toLegacySlot`). */
export const toLegacyPlan = (plan: WeeklyPlan, legacy: LegacyParts): LegacyWeeklyPlan => ({ slots: plan.slots.map((s) => toLegacySlot(s, legacy)) });

/**
 * The week with one part of one meal emptied, unless it is the first part. A legacy picker puts its pick in place of
 * the whole part, so it asks `slotConflicts` to add a candidate to the part emptied.
 */
export function withPartEmptied(plan: WeeklyPlan, key: `${Day}-${Meal}`, part: number, first: number): WeeklyPlan {
  if (part === first) return plan;
  return { slots: plan.slots.map((s) => (`${s.day}-${s.meal_slot}` === key ? { ...s, parts: { ...s.parts, [part]: [] } } : s)) };
}

/** Locked values for one legacy meal, as rule cases write pins. A `null` curry or subzi holds that part empty. */
export interface SlotPins {
  base_id?: number;
  curry_id?: number | null;
  subzi_id?: number | null;
  extra_ids?: number[];
}
export type LegacyPins = Partial<Record<`${Day}-${Meal}`, SlotPins>>;

/** Pins by part: `undefined` is free, `null` curry or subzi is locked empty, extras lock to their list. */
export function toPartPins(p: SlotPins, legacy: LegacyParts): PartPins {
  const pins: Record<number, readonly number[]> = {};
  if (p.base_id !== undefined) pins[legacy.base] = [p.base_id];
  if (p.curry_id !== undefined) pins[legacy.curry] = p.curry_id === null ? [] : [p.curry_id];
  if (p.subzi_id !== undefined) pins[legacy.subzi] = p.subzi_id === null ? [] : [p.subzi_id];
  if (p.extra_ids !== undefined) pins[legacy.extra] = [...p.extra_ids];
  return pins;
}

export function toWeekPartPins(p: LegacyPins, legacy: LegacyParts): WeekPartPins {
  const week: WeekPartPins = {};
  for (const key of Object.keys(p) as (keyof LegacyPins)[]) {
    const slot = p[key];
    if (slot) week[key] = toPartPins(slot, legacy);
  }
  return week;
}
