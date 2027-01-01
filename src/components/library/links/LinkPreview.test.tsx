/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import { ownedChanges } from '@/rules';
import { saveWeekPlan } from '@/services/plan-db';
import { getISOWeekStart } from '@/services/week-utils';
import { legacyPartIds, type LegacyParts } from '@/db/parts';
import { upgradeSlot, type LegacyWeeklyPlan as WeeklyPlan } from '@/db/plan-upgrade';
import type { PlanningInput, PlanningOptions, PlanningOutcome } from '@/services/plan-generation';
import { usePlanStore } from '@/stores/plan-store';
import type { ComponentRecord } from '@/types/component';
import { LinkPreview } from './LinkPreview';

const dish = (id: number, name: string, type: keyof LegacyParts, parts: LegacyParts): ComponentRecord =>
  ({ id, name, part_id: parts[type], tags: {}, created_at: '' });

const week = (curry_id: number): WeeklyPlan => ({ slots: [{ day: 'monday', meal_slot: 'lunch', base_id: 1, curry_id, extra_ids: [] }] } as WeeklyPlan);

/** Plans Paneer unless the dish owns an exclude rule; records what it was asked to plan. */
function stubRun() {
  const calls: { input: PlanningInput; opts: PlanningOptions }[] = [];
  const run = async (input: PlanningInput, opts: PlanningOptions): Promise<PlanningOutcome> => {
    calls.push({ input, opts });
    const excluded = input.rules.some((r) => r.owner_component_id === 2 && r.spec.template === 'exclude');
    const plan = { slots: week(excluded ? 3 : 2).slots.map((s) => upgradeSlot(s, legacyPartIds(input.parts))) };
    return { plan, problems: [], ruleIssues: [], paired: [], stoppedEarly: false };
  };
  return { run, calls };
}

/** Stores a legacy week by part, with its locks by dish. */
const saveThisWeek = async (data: { plan: WeeklyPlan; locks: Record<string, number[]> }) => {
  const legacy = legacyPartIds(await db.parts.toArray());
  return saveWeekPlan(getISOWeekStart(new Date()), { slots: data.plan.slots.map((s) => upgradeSlot(s, legacy)) }, data.locks);
};

const NONE = { days: [], meals: [], neverAuto: false };

afterEach(() => cleanup());

beforeEach(async () => {
  await db.components.clear();
  await db.rules.clear();
  await db.parts.clear();
  await db.tag_groups.clear();
  const { parts } = await db.transaction('rw', db.parts, db.tag_groups, db.components, db.app_state, () => ensurePartsAndTagGroups()); // the app creates them at start
  const P = legacyPartIds(parts);
  await db.saved_plans.clear();
  // The plan store is a module singleton; start every test unhydrated.
  usePlanStore.setState({ plan: null, locks: {}, hydrated: false });
  await db.components.bulkAdd([dish(1, 'Pulao', 'base', P), dish(2, 'Paneer', 'curry', P), dish(3, 'Dal', 'curry', P)]);
});

describe('LinkPreview', () => {
  it('shows the week before and after the unsaved changes, planned around the locks', async () => {
    await saveThisWeek({ plan: week(2), locks: { 'monday-lunch': [1] } });
    const { run, calls } = stubRun();
    const changes = ownedChanges(0, [], { ...NONE, neverAuto: true });
    render(<LinkPreview dishId={2} dishName="Paneer" changes={changes} run={run} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Preview on this week' }));

    expect(await screen.findByRole('table', { name: 'After' })).toHaveTextContent('Pulao, Dal');
    expect(screen.getByRole('table', { name: 'Before' })).toHaveTextContent('Pulao, Paneer');
    expect(screen.getByText(/1 meal changes/)).toBeInTheDocument();
    expect(calls).toHaveLength(2);
    expect(calls[0].opts.pins).toEqual({ 'monday-lunch': { [legacyPartIds(await db.parts.toArray()).base]: [1] } });
    expect(calls[1].input.rules.some((r) => r.id === -1)).toBe(true);
  });

  it('says so when the changes would not change the week', async () => {
    await saveThisWeek({ plan: week(2), locks: {} });
    const { run } = stubRun();
    render(<LinkPreview dishId={2} dishName="Paneer" changes={{}} run={run} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Preview on this week' }));

    expect(await screen.findByText('This would not change the week.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('is absent in add mode', async () => {
    await saveThisWeek({ plan: week(2), locks: {} });
    render(<LinkPreview dishId={undefined} dishName="New" changes={{}} run={stubRun().run} />);
    await waitFor(() => expect(usePlanStore.getState().hydrated).toBe(true));
    expect(screen.queryByRole('button', { name: 'Preview on this week' })).not.toBeInTheDocument();
  });

  it('is absent when there is no plan', async () => {
    render(<LinkPreview dishId={2} dishName="Paneer" changes={{}} run={stubRun().run} />);
    await waitFor(() => expect(usePlanStore.getState().hydrated).toBe(true));
    expect(screen.queryByRole('button', { name: 'Preview on this week' })).not.toBeInTheDocument();
  });
});
