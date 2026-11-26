// Bridge until the store and the board hold plans by part (Stage 4, Task 5): the store holds legacy meals (base, curry,
// subzi, extras) with locks by role, while plan storage, plan generation and pins work by part with locks by dish.
// Every conversion between the two happens here or through `src/services/legacy-slots.ts`.
import { db } from '@/db/client';
import type { ActivePlanRecord, SavedPlanRecord } from '@/db/client';
import { legacyPartIds, type LegacyParts } from '@/db/parts';
import { roleLocksOf, upgradeLocks, type RoleLocks } from '@/db/plan-upgrade';
import type { WeekPartPins } from '@/planner';
import { toLegacyPlan, toPartPlan } from '@/services/legacy-slots';
import { getActivePlan, getWeekPlan, saveActivePlan, saveWeekPlan } from '@/services/plan-db';
import type { PlanningInput, PlanningOutcome } from '@/services/plan-generation';
import { pinsFromLocks } from '@/services/pins';
import type { LegacyWeeklyPlan } from '@/types/plan';

export type { RoleLocks };
type Legacy<R, K extends keyof R> = Omit<R, K | 'locks'> & { [P in K]: LegacyWeeklyPlan } & { locks: RoleLocks };
export type LegacyActivePlan = Legacy<ActivePlanRecord, 'plan'>;
export type LegacySavedPlan = Legacy<SavedPlanRecord, 'slots'>;
export type LegacyOutcome = Omit<PlanningOutcome, 'plan'> & { plan: LegacyWeeklyPlan };

export const storedLegacyParts = async (): Promise<LegacyParts> => legacyPartIds(await db.parts.toArray());

/** A stored plan and its dish locks as legacy meals and role locks. */
function fromStored(plan: ActivePlanRecord['plan'], locks: ActivePlanRecord['locks'], legacy: LegacyParts) {
  const legacyPlan = toLegacyPlan(plan, legacy);
  return { plan: legacyPlan, locks: roleLocksOf(locks ?? {}, legacyPlan.slots) };
}

export async function getLegacyActivePlan(): Promise<LegacyActivePlan | undefined> {
  const record = await getActivePlan();
  if (!record) return undefined;
  return { ...record, ...fromStored(record.plan, record.locks, await storedLegacyParts()) };
}

export async function getLegacyWeekPlan(weekStart: string): Promise<LegacySavedPlan | undefined> {
  const record = await getWeekPlan(weekStart);
  if (!record) return undefined;
  const { plan, locks } = fromStored(record.slots, record.locks, await storedLegacyParts());
  return { ...record, slots: plan, locks };
}

export async function saveLegacyActivePlan(data: { plan: LegacyWeeklyPlan; locks: RoleLocks }): Promise<void> {
  await saveActivePlan({ plan: toPartPlan(data.plan, await storedLegacyParts()), locks: upgradeLocks(data.locks, data.plan.slots) });
}

export async function saveLegacyWeekPlan(weekStart: string, plan: LegacyWeeklyPlan, locks: RoleLocks): Promise<void> {
  await saveWeekPlan(weekStart, toPartPlan(plan, await storedLegacyParts()), upgradeLocks(locks, plan.slots));
}

/** A planning outcome with its plan as legacy meals. */
export const toLegacyOutcome = (outcome: PlanningOutcome, legacy: LegacyParts): LegacyOutcome =>
  ({ ...outcome, plan: toLegacyPlan(outcome.plan, legacy) });

/** Pins for a re-plan of a legacy week from its role locks (see `pinsFromLocks`). */
export function legacyPinsFromLocks(plan: LegacyWeeklyPlan, locks: RoleLocks, input: Pick<PlanningInput, 'library' | 'parts'>): WeekPartPins {
  return pinsFromLocks(toPartPlan(plan, legacyPartIds(input.parts)), upgradeLocks(locks, plan.slots), input.library, input.parts).pins;
}
