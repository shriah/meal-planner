// Converts plans stored before v25 (base/curry/subzi/extras, locks by role) to plans by part and locks by dish.
import type { LegacyParts } from './parts';
import type { DishLocks, LegacyPlanSlot, MealKey, PlanSlot } from '@/types/plan';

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

/**
 * Dish locks as role locks, for code that still holds legacy meals: a role is locked when it holds a dish and every
 * dish it holds is locked. The inverse of `upgradeLocks`, except that a lock on a role with no dish is not kept.
 */
export function roleLocksOf(locks: DishLocks, slots: readonly LegacyPlanSlot[]): RoleLocks {
  const out: RoleLocks = {};
  for (const s of slots) {
    const key: MealKey = `${s.day}-${s.meal_slot}`;
    const held = new Set(locks[key] ?? []);
    for (const role of ROLES) {
      const ids = roleDishes(s, role);
      if (ids.length && ids.every((id) => held.has(id))) out[`${key}-${role}`] = true;
    }
  }
  return out;
}
