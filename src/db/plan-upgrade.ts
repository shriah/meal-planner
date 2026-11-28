// Converts plans stored before v25 (base/curry/subzi/extras, locks by role) to plans by part and locks by dish.
import type { LegacyParts } from './parts';
import type { DayOfWeek, DishLocks, MealKey, PlanSlot } from '@/types/plan';
import type { MealSlot } from '@/types/preferences';

/** A meal as plans stored it before v25 (one base, curry and subzi, many extras). For upgrades and tests of them. */
export interface LegacyPlanSlot {
  day: DayOfWeek;
  meal_slot: MealSlot;
  base_id: number;
  curry_id?: number;
  subzi_id?: number;
  extra_ids: number[];
}

/** A week of meals as plans stored it before v25. */
export interface LegacyWeeklyPlan {
  slots: LegacyPlanSlot[];
}

/** A legacy meal by part. Every converted part is present, `[]` when it holds no dish. */
export function upgradeSlot(s: LegacyPlanSlot, legacy: LegacyParts): PlanSlot {
  return {
    day: s.day,
    meal_slot: s.meal_slot,
    parts: {
      [legacy.base]: [s.base_id],
      [legacy.curry]: s.curry_id === undefined ? [] : [s.curry_id],
      [legacy.subzi]: s.subzi_id === undefined ? [] : [s.subzi_id],
      [legacy.extra]: [...s.extra_ids],
    },
  };
}

const ROLES = ['base', 'curry', 'subzi', 'extras'] as const;
type Role = (typeof ROLES)[number];
/** Locks by role (`monday-lunch-curry: true`), as plans were locked before v25. */
export type RoleLocks = Record<string, boolean>;

function roleDishes(s: LegacyPlanSlot, role: Role): number[] {
  switch (role) {
    case 'base': return [s.base_id];
    case 'curry': return s.curry_id === undefined ? [] : [s.curry_id];
    case 'subzi': return s.subzi_id === undefined ? [] : [s.subzi_id];
    case 'extras': return s.extra_ids;
  }
}

/**
 * Role locks (`monday-lunch-curry: true`) as the dishes they held, by meal. A lock whose role holds no dish, or whose
 * meal has no slot, holds nothing and is dropped; so is a meal left with no locked dish.
 */
export function upgradeLocks(old: RoleLocks, slots: readonly LegacyPlanSlot[]): DishLocks {
  const out: DishLocks = {};
  for (const s of slots) {
    const key: MealKey = `${s.day}-${s.meal_slot}`;
    const ids = ROLES.filter((role) => old[`${key}-${role}`] === true).flatMap((role) => roleDishes(s, role));
    const unique = [...new Set(ids)];
    if (unique.length) out[key] = unique;
  }
  return out;
}
