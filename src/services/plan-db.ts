import { db } from '@/db/client';
import type { SavedPlanRecord } from '@/db/client';
import type { DishLocks, WeeklyPlan } from '@/types/plan';

// Plans are stored by part, with locks by dish: one record per week, this week's included.

/** Saves the plan of the week starting `weekStart` (YYYY-MM-DD, a Monday), over the one it had. */
export async function saveWeekPlan(weekStart: string, plan: WeeklyPlan, locks: DishLocks): Promise<void> {
  // One transaction, so two saves at once cannot both find no record and add one each.
  await db.transaction('rw', db.saved_plans, async () => {
    const existing = await db.saved_plans.where('week_start').equals(weekStart).first();
    const row = { week_start: weekStart, slots: plan, locks, created_at: new Date().toISOString() };
    if (existing) await db.saved_plans.update(existing.id, row);
    else await db.saved_plans.add(row);
  });
}

/** The saved plan of a week, or undefined when none was saved for it. */
export async function getWeekPlan(weekStart: string): Promise<SavedPlanRecord | undefined> {
  return db.saved_plans.where('week_start').equals(weekStart).first();
}
