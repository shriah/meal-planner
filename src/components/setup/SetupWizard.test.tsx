/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { seedIndianLibrary } from '@/test/indian-library';
import { startLibrary } from '@/db/new-library';
import { takeSnapshot } from '@/services/snapshot';
import { getWeekPlan } from '@/services/plan-db';
import { getISOWeekStart } from '@/services/week-utils'
import { getSetupState } from '@/services/setup-db';
import { usePlanStore } from '@/stores/plan-store';
import { SetupGate } from './SetupGate';
import { SetupWizard } from './SetupWizard';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

afterEach(cleanup);
beforeEach(async () => {
  router.push.mockClear();
  router.replace.mockClear();
  toast.error.mockClear();
  toast.success.mockClear();
  window.scrollTo = vi.fn();
  usePlanStore.setState({ plan: null, locks: {}, isGenerating: false });
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
  await startLibrary();
});

const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const cuisine = (name: string) => screen.getByRole('checkbox', { name: new RegExp(`^${name} `) });
const diet = (name: string) => screen.getByRole('radio', { name: new RegExp(`^${name} (No|You)`) });
const allRows = async () => (await takeSnapshot()).tables;
/** Chooses cuisines on the first page and goes to the second. */
async function choose(...names: string[]) {
  await title('What do you cook?');
  for (const name of names) await userEvent.click(cuisine(name));
  await press('Next');
  await title('What do you eat?');
}

describe('the first run', () => {
  it('asks for the cuisines, then goes from question to question to a planned week', async () => {
    render(<SetupWizard />);
    await title('What do you cook?');
    expect(screen.getAllByRole('checkbox').every((c) => c.getAttribute('aria-checked') === 'false')).toBe(true);
    // Nothing is chosen for anybody, and there is nothing to go on without.
    expect(screen.queryByRole('button', { name: 'Skip this' })).not.toBeInTheDocument();
    await press('Next');
    expect(screen.getByRole('alert')).toHaveTextContent('Choose an answer to go on.');
    await choose('Indian');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    expect(screen.getAllByRole('radio').some((r) => r.getAttribute('aria-checked') === 'true')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Skip this' })).not.toBeInTheDocument();
    await press('Next');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    // Eating meat adds the question of how often.
    await userEvent.click(diet('Meat or fish too'));
    expect(screen.getByText('Step 2 of 7')).toBeInTheDocument();
    // Which meat has to be said too.
    await press('Next');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Which of these do you eat?' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Fish', 'Chicken', 'Mutton', 'Egg']);
    await press('Fish');
    await press('Chicken');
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
    for (const line of ['You get the dishes of: Indian.', 'No mutton or egg', 'Vegetarian on Tuesday', 'Rice only at lunch', 'Meat or fish 2 to 3 times a week', 'Never Baingan Bharta']) expect(screen.getByText(line)).toBeInTheDocument();
    expect(await screen.findByText('We tried a week with your dishes, and all of this fits.')).toBeInTheDocument();
    // Nothing is stored before the end.
    expect((await db.app_state.get('app'))).toEqual({ id: 'app', initialised: true, setup: 'pending', cuisines: [] });
    expect(await db.components.count()).toBe(0);
    expect(screen.queryByRole('button', { name: 'Save only' })).not.toBeInTheDocument();
    await press('Plan my week');

    // A real week is planned and saved first, which takes more than the usual second on a busy machine.
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/'), { timeout: 15_000 });
    expect((await getSetupState()).setup).toBe('done');
    expect((await getWeekPlan(getISOWeekStart(new Date())))!.slots.slots).toHaveLength(21);
    expect((await db.rules.toArray()).map((r) => r.name)).toContain('Never Baingan Bharta');
    // The page goes on showing what was saved until the week opens.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Here is what will be set up');
  }, 30_000);

  it('shows nothing Indian to somebody who cooks something else', async () => {
    render(<SetupWizard />);
    await choose('Italian', 'Mexican');
    await userEvent.click(diet('Meat or fish too'));
    await press('Beef');
    let steps = 0;
    while (!screen.queryByRole('button', { name: 'Plan my week' })) {
      await press('Next');
      expect(document.body.textContent).not.toMatch(/indian|curry|curries|subzi|tiffin/i);
      steps++;
    }
    expect(steps).toBe(5);
  });

  it('keeps the answers that still mean something when the cuisines are changed', async () => {
    render(<SetupWizard />);
    await choose('Indian');
    await userEvent.click(diet('Meat or fish too'));
    await press('Mutton');
    await press('Fri');
    await press('Next');
    await title('What are your meals like?');
    await userEvent.click(within(screen.getByRole('group', { name: 'Dinner' })).getByRole('button', { name: 'Rice' }));
    await press('Back');
    await press('Back');
    await userEvent.click(cuisine('Indian'));
    await choose('Chinese');
    expect(diet('Meat or fish too')).toBeChecked();
    expect(screen.getByRole('button', { name: 'Fri' })).toHaveAttribute('aria-pressed', 'true');
    // Another cuisine has other meats, so they are asked again.
    expect(screen.queryByRole('button', { name: 'Mutton' })).not.toBeInTheDocument();
    await press('Pork');
    await press('Next');
    const pressed = within(await screen.findByRole('group', { name: 'Dinner' })).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(pressed.map((b) => b.textContent)).toEqual(['Pasta and grains', 'Cooked dishes']);
  });

  it('gives an empty library to somebody who wants only their own dishes', async () => {
    render(<SetupWizard />);
    await title('What do you cook?');
    await userEvent.click(cuisine('Italian'));
    await userEvent.click(cuisine('Only my own dishes'));
    expect(cuisine('Italian')).not.toBeChecked();
    await press('Next');
    await title('Here is what will be set up');
    expect(screen.getByText(/^Your library starts empty/)).toBeInTheDocument();
    await press('Go to my library');
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/library'));
    expect(await db.components.count()).toBe(0);
    expect((await db.parts.toArray()).map((p) => p.name)).toEqual(['Main', 'Side']);
    expect(await getWeekPlan(getISOWeekStart(new Date()))).toBeUndefined();
  });

  it('can be skipped at once, with dishes nobody has to avoid, and says so', async () => {
    render(<SetupWizard />);
    await title('What do you cook?');
    await press('Skip setup');
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/'));
    expect((await getSetupState()).setup).toBe('skipped');
    expect((await db.rules.toArray()).map((r) => r.name)).toContain('No meat, fish or egg');
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('Meat, fish and egg are left out'));
  });

  it('can be skipped from a later step, with what was chosen until then', async () => {
    render(<SetupWizard />);
    await choose('Middle Eastern');
    await userEvent.click(diet('Meat or fish too'));
    await press('Chicken');
    await press('Next');
    await press('Skip setup');
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/'));
    expect((await db.components.toArray()).map((d) => d.name)).toContain('Falafel Wrap');
    expect((await db.rules.toArray()).map((r) => r.name)).toContain('No fish, lamb or egg');
    expect((await getSetupState()).setup_answers?.proteins).toHaveLength(1);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('stays where it is, and says so, when nothing could be stored', async () => {
    render(<SetupWizard />);
    await title('What do you cook?');
    const failing = vi.spyOn(db.components, 'bulkPut').mockRejectedValue(new Error('full'));
    await press('Skip setup');
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    failing.mockRestore();
    expect(router.push).not.toHaveBeenCalled();
    expect(await db.app_state.get('app')).toEqual({ id: 'app', initialised: true, setup: 'pending', cuisines: [] });
    expect(await db.parts.count()).toBe(0);
    await press('Skip setup');
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/'));
  });
});

describe('a run over a library that is there', () => {
  // Made before cuisines were chosen, so its state names none.
  beforeEach(async () => {
    await db.app_state.clear();
    await seedIndianLibrary();
    await db.app_state.put({ id: 'app', initialised: true, setup: 'done', setup_answers: { diet: ['egg'], 'veg-days': ['friday'] } });
  });

  it('is not changed by opening setup, going through it and closing it', async () => {
    const before = await allRows();
    render(<SetupWizard />);
    await title('Do you cook anything else?');
    expect(screen.queryByRole('checkbox', { name: /^Indian/ })).not.toBeInTheDocument();
    expect(screen.getByText('Already in your library: Indian.')).toBeInTheDocument();
    await userEvent.click(cuisine('Italian'));
    // Only ticked, not given yet.
    expect(screen.getByText('Already in your library: Indian.')).toBeInTheDocument();
    for (let i = 0; i < 5; i++) await press('Next');
    await title('Here is what will be set up');
    await press('Close');
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/rules'));
    expect(await allRows()).toEqual(before);
  });

  it('opens with the answers saved last time, and may be saved without planning', async () => {
    const dishes = await db.components.toArray();
    render(<SetupWizard />);
    await title('Do you cook anything else?');
    await press('Next');
    expect(diet('Vegetarian with eggs')).toBeChecked();
    expect(screen.getByRole('button', { name: 'Fri' })).toHaveAttribute('aria-pressed', 'true');
    for (let i = 0; i < 4; i++) await press('Next');
    await press('Save only');
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/rules'));
    expect(await getWeekPlan(getISOWeekStart(new Date()))).toBeUndefined();
    expect(await db.components.toArray()).toEqual(dishes);
    expect((await db.app_state.get('app'))?.cuisines).toBeUndefined();
  });

  it('sets nothing up for a skipped step, and answers it again when gone back to', async () => {
    await db.app_state.update('app', { setup_answers: undefined });
    render(<SetupWizard />);
    await title('Do you cook anything else?');
    for (let i = 0; i < 6; i++) await press('Skip this');
    expect(await screen.findByText('Nothing new: any dish may be planned on any day.')).toBeInTheDocument();
    for (let i = 0; i < 5; i++) await press('Back');
    await title('What do you eat?');
    expect(diet('Vegetarian')).not.toBeChecked();
    await userEvent.click(diet('Vegetarian'));
    expect(diet('Vegetarian')).toBeChecked();
  });
});

describe('SetupGate', () => {
  it('sends somebody new to setup', async () => {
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
