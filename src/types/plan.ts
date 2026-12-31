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
  /** Nothing is planned for this meal (eating out, no breakfast): its parts are empty and no rule reads it. */
  skipped?: true;
  /** The rule that skipped the meal. Absent when it was skipped by hand: that choice is kept when the week is planned again. */
  skippedBy?: number;
  /** Planned by hand though a rule skips it: kept when the week is planned again. */
  unskipped?: true;
  /** Dishes of this meal cooked at an earlier one: dish id to the meal it was cooked for. Not cooked or bought again. */
  leftovers?: Record<number, MealKey>;
}

export interface WeeklyPlan {
  slots: PlanSlot[];
}

/** Locked dishes by meal. A locked dish stays when the week is planned again. */
export type DishLocks = Partial<Record<MealKey, number[]>>;
