/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { runSeed } from '@/db/seed';
import { getWeekPlan } from '@/services/plan-db';
import { getISOWeekStart } from '@/services/week-utils'
import { getSetupState } from '@/services/setup-db';
import { usePlanStore } from '@/stores/plan-store';
import { SetupGate } from './SetupGate';
import { SetupWizard } from './SetupWizard';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(cleanup);
beforeEach(async () => {
  router.push.mockClear();
  router.replace.mockClear();
  window.scrollTo = vi.fn();
  usePlanStore.setState({ plan: null, locks: {}, isGenerating: false });
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
  await runSeed();
});

const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const title = (name: string) => screen.findByRole('heading', { level: 1, name });

describe('SetupWizard', () => {
  it('goes from the first question to a planned week', async () => {
    render(<SetupWizard />);
    await title('What do you eat?');
    expect(screen.getByText('Step 1 of 5')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Vegetarian No meat/ })).toBeChecked();
    // Eating everything adds the question of how often.
    await userEvent.click(screen.getByRole('radio', { name: /^Everything/ }));
    expect(screen.getByText('Step 1 of 6')).toBeInTheDocument();
    await press('Tue');
    await press('Next');
    await title('What are your meals like?');
    expect(within(screen.getByRole('group', { name: 'Dinner' })).getByRole('button', { name: 'Breads' })).toHaveAttribute('aria-pressed', 'true');
    await press('Next');
    await title('How often do you eat meat and fish?');
    await press('Next');
    await press('Next');
    await title('Is there anything you never want?');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search dishes' }), 'baingan');
    await press('Baingan Bharta');
    expect(screen.getByText('Left out: Baingan Bharta')).toBeInTheDocument();
    await press('Next');

    await title('Here is what will be set up');
    for (const line of ['Vegetarian on Tuesday', 'Rice only at lunch', 'Meat or fish 2 to 3 times a week', 'Never Baingan Bharta']) expect(screen.getByText(line)).toBeInTheDocument();
    expect(await screen.findByText('We tried a week with your dishes, and all of this fits.')).toBeInTheDocument();
    expect((await getSetupState()).setup).toBe('pending');
    expect(screen.queryByRole('button', { name: 'Save only' })).not.toBeInTheDocument();
    await press('Plan my week');

    // A real week is planned and saved first, which takes more than the usual second on a busy machine.
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/'), { timeout: 15_000 });
    expect((await getSetupState()).setup).toBe('done');
    expect((await getWeekPlan(getISOWeekStart(new Date())))!.slots.slots).toHaveLength(21);
    expect((await db.rules.toArray()).map((r) => r.name)).toContain('Never Baingan Bharta');
  }, 30_000);

  it('can be skipped from any step, which is remembered', async () => {
    const rules = await db.rules.toArray();
    render(<SetupWizard />);
    await title('What do you eat?');
    await press('Next');
    await press('Skip setup');
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/'));
    expect((await getSetupState()).setup).toBe('skipped');
    expect(await db.rules.toArray()).toEqual(rules);
  });

  it('sets nothing up for a skipped step, and answers it again when gone back to', async () => {
    render(<SetupWizard />);
    await title('What do you eat?');
    await press('Skip this');
    await title('What are your meals like?');
    await press('Back');
    expect(screen.getByRole('radio', { name: /^Vegetarian No meat/ })).not.toBeChecked();
    await press('Skip this');
    await press('Skip this');
    await press('Skip this');
    await press('Skip this');
    await press('Skip this');
    expect(await screen.findByText('Nothing new: any dish may be planned on any day.')).toBeInTheDocument();
    for (let i = 0; i < 5; i++) await press('Back');
    await userEvent.click(screen.getByRole('radio', { name: /^Vegetarian No meat/ }));
    expect(screen.getByRole('radio', { name: /^Vegetarian No meat/ })).toBeChecked();
  });

  it('opens again with the answers saved last time, and may be saved without planning', async () => {
    await db.app_state.update('app', { setup: 'done', setup_answers: { diet: ['egg'], 'veg-days': ['friday'] } });
    render(<SetupWizard />);
    await title('What do you eat?');
    expect(screen.getByRole('radio', { name: /^Vegetarian with eggs/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Fri' })).toHaveAttribute('aria-pressed', 'true');
    for (let i = 0; i < 4; i++) await press('Next');
    await press('Save only');
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/rules'));
    expect(await getWeekPlan(getISOWeekStart(new Date()))).toBeUndefined();
  });

  it('says there is nothing to ask of an empty library', async () => {
    await db.components.clear();
    render(<SetupWizard />);
    await title('Nothing to ask yet');
  });
});

describe('SetupGate', () => {
  it('sends a library just created to setup', async () => {
    render(<SetupGate><p>the week</p></SetupGate>);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/setup'));
    expect(screen.queryByText('the week')).not.toBeInTheDocument();
  });

  it.each([undefined, 'done', 'skipped'] as const)('shows the week when setup is %s', async (setup) => {
    await db.app_state.put({ id: 'app', initialised: true, ...(setup && { setup }) });
    render(<SetupGate><p>the week</p></SetupGate>);
    expect(await screen.findByText('the week')).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });
});
