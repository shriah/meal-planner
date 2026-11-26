import { db } from '@/db/client';
import type { ActivePlanRecord, SavedPlanRecord } from '@/db/client';
import type { DishLocks, WeeklyPlan } from '@/types/plan';
import { getISOWeekStart } from '@/services/week-utils';

// Plans are stored by part, with locks by dish.

export async function getActivePlan(): Promise<ActivePlanRecord | undefined> {
  return db.active_plan.get('current');
}

async function putActivePlan(stored: Pick<ActivePlanRecord, 'plan' | 'locks'>): Promise<void> {
  await db.active_plan.put({ id: 'current', ...stored, updated_at: new Date().toISOString() });
}

export async function saveActivePlan(data: { plan: WeeklyPlan; locks: DishLocks }): Promise<void> {
  await putActivePlan({ plan: data.plan, locks: data.locks });
}

export async function clearActivePlan(): Promise<void> {
  await db.active_plan.delete('current');
}

/**
 * Saves a week plan keyed by ISO week start date (YYYY-MM-DD, Monday).
 * Upserts: if a record already exists for this week, it is overwritten.
 * Write-through: if weekStart matches the current week, also saves to active_plan (D-03, D-09).
 */
export async function saveWeekPlan(
  weekStart: string,
  plan: WeeklyPlan,
  locks: DishLocks
): Promise<void> {
  const existing = await db.saved_plans.where('week_start').equals(weekStart).first();
  if (existing) {
    await db.saved_plans.update(existing.id, {
      slots: plan,
      locks,
      created_at: new Date().toISOString(),
    });
  } else {
    await db.saved_plans.add({
      week_start: weekStart,
      slots: plan,
      locks,
      created_at: new Date().toISOString(),
    });
  }
  // Write-through to active_plan if this is the current week
  const currentWeekStart = getISOWeekStart(new Date());
  if (weekStart === currentWeekStart) {
    await putActivePlan({ plan, locks });
  }
}

/**
 * Retrieves a saved week plan by its ISO week start date.
 * Returns undefined if no plan has been saved for that week.
 */
export async function getWeekPlan(weekStart: string): Promise<SavedPlanRecord | undefined> {
  return db.saved_plans.where('week_start').equals(weekStart).first();
}
