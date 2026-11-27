import type { MealSlot } from './preferences';

// Rule definitions live in src/rules; this module holds the plan shapes the app stores.

export type DayOfWeek =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export const ALL_DAYS: DayOfWeek[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

export type MealKey = `${DayOfWeek}-${MealSlot}`;

/** One meal of a stored plan: the dish ids in each part, keyed by part id. */
export interface PlanSlot {
  day: DayOfWeek;
  meal_slot: MealSlot;
  parts: Record<number, number[]>;
}

export interface WeeklyPlan {
  slots: PlanSlot[];
}

/** Locked dishes by meal. A locked dish stays when the week is planned again. */
export type DishLocks = Partial<Record<MealKey, number[]>>;

/** A meal as plans stored it before v25 (one base, curry and subzi, many extras). For upgrades and the rule-case harness. */
export interface LegacyPlanSlot {
  day: DayOfWeek;
  meal_slot: MealSlot;
  base_id: number;
  curry_id?: number;
  subzi_id?: number;
  extra_ids: number[];
}

/** A week of legacy meals: plans are stored and shown by part; this shape is kept only for upgrades and the rule-case harness. */
export interface LegacyWeeklyPlan {
  slots: LegacyPlanSlot[];
}
