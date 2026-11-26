import { db } from '@/db/client';
import type { ActivePlanRecord, SavedPlanRecord } from '@/db/client';
import { legacyPartIds, type LegacyParts } from '@/db/parts';
import { upgradeLocks, upgradeSlot } from '@/db/plan-upgrade';
import { toLegacySlot } from '@/services/legacy-slots';
import type { DishLocks, LegacyWeeklyPlan as WeeklyPlan, MealKey } from '@/types/plan';
import { getISOWeekStart } from '@/services/week-utils';

// Plans are stored by part with locks by dish; the app still plans in the legacy shape with locks by role, so this
// module converts at the edge both ways.
type RoleLocks = Record<string, boolean>;
type Legacy<R, K extends keyof R> = Omit<R, K | 'locks'> & { [P in K]: WeeklyPlan } & { locks: RoleLocks };
export type LegacyActivePlan = Legacy<ActivePlanRecord, 'plan'>;
export type LegacySavedPlan = Legacy<SavedPlanRecord, 'slots'>;

const legacyParts = async (): Promise<LegacyParts> => legacyPartIds(await db.parts.toArray());
const ROLES = ['base', 'curry', 'subzi', 'extras'] as const;

/** Stored dish locks as role locks: a role is locked when it holds a dish and every dish it holds is locked. */
function roleLocks(locks: DishLocks, plan: WeeklyPlan): RoleLocks {
  const out: RoleLocks = {};
  for (const s of plan.slots) {
    const key: MealKey = `${s.day}-${s.meal_slot}`;
    const held = new Set(locks[key] ?? []);
    const dishes = { base: [s.base_id], curry: s.curry_id === undefined ? [] : [s.curry_id], subzi: s.subzi_id === undefined ? [] : [s.subzi_id], extras: s.extra_ids };
    for (const role of ROLES) if (dishes[role].length && dishes[role].every((id) => held.has(id))) out[`${key}-${role}`] = true;
  }
  return out;
}

async function toStored(plan: WeeklyPlan, locks: RoleLocks) {
  const legacy = await legacyParts();
  return { plan: { slots: plan.slots.map((s) => upgradeSlot(s, legacy)) }, locks: upgradeLocks(locks, plan.slots) };
}

function fromStored(plan: ActivePlanRecord['plan'], locks: DishLocks, legacy: LegacyParts): { plan: WeeklyPlan; locks: RoleLocks } {
  const legacyPlan = { slots: plan.slots.map((s) => toLegacySlot(s, legacy)) };
  return { plan: legacyPlan, locks: roleLocks(locks ?? {}, legacyPlan) };
}

export async function getActivePlan(): Promise<LegacyActivePlan | undefined> {
  const record = await db.active_plan.get('current');
  if (!record) return undefined;
  return { ...record, ...fromStored(record.plan, record.locks, await legacyParts()) };
}

async function putActivePlan(stored: Pick<ActivePlanRecord, 'plan' | 'locks'>): Promise<void> {
  await db.active_plan.put({ id: 'current', ...stored, updated_at: new Date().toISOString() });
}

export async function saveActivePlan(data: { plan: WeeklyPlan; locks: RoleLocks }): Promise<void> {
  await putActivePlan(await toStored(data.plan, data.locks));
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
  roleLocks: RoleLocks
): Promise<void> {
  const { plan: byPart, locks } = await toStored(plan, roleLocks);
  const existing = await db.saved_plans.where('week_start').equals(weekStart).first();
  if (existing) {
    await db.saved_plans.update(existing.id, {
      slots: byPart,
      locks,
      created_at: new Date().toISOString(),
    });
  } else {
    await db.saved_plans.add({
      week_start: weekStart,
      slots: byPart,
      locks,
      created_at: new Date().toISOString(),
    });
  }
  // Write-through to active_plan if this is the current week
  const currentWeekStart = getISOWeekStart(new Date());
  if (weekStart === currentWeekStart) {
    await putActivePlan({ plan: byPart, locks });
  }
}

/**
 * Retrieves a saved week plan by its ISO week start date.
 * Returns undefined if no plan has been saved for that week.
 */
export async function getWeekPlan(weekStart: string): Promise<LegacySavedPlan | undefined> {
  const record = await db.saved_plans.where('week_start').equals(weekStart).first();
  if (!record) return undefined;
  const { plan, locks } = fromStored(record.slots, record.locks, await legacyParts());
  return { ...record, slots: plan, locks };
}
