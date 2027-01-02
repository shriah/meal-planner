/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toaster } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { seedIndianLibrary } from '@/test/indian-library';
import { saveWeekPlan } from '@/services/plan-db';
import { addWeeks, getISOWeekStart } from '@/services/week-utils';
import { usePlanStore } from '@/stores/plan-store';
import type { WeeklyPlan } from '@/types/plan';
import { ShoppingPage } from './ShoppingPage';

const week = getISOWeekStart(new Date());
const idOf = async (name: string) => (await db.components.toArray()).find((c) => c.name === name)!.id;
const planOf = async (...names: string[]): Promise<WeeklyPlan> => ({ slots: [{ day: 'monday', meal_slot: 'lunch', parts: { 1: await Promise.all(names.map(idOf)) } }] });
const save = async (weekStart: string, ...names: string[]) => saveWeekPlan(weekStart, await planOf(...names), {});
const section = (name: string) => screen.findByRole('region', { name });

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await seedIndianLibrary();
  usePlanStore.setState({ currentWeekStart: week, plan: null });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ShoppingPage', () => {
  it('lists what this week needs by shop group, with staples apart and collapsed', async () => {
    await save(week, 'Raita', 'Papad');
    render(<ShoppingPage />);

    expect(within(await section('Dairy and eggs')).getByRole('checkbox', { name: 'Curd' })).not.toBeChecked();
    expect(within(await section('Vegetables and fruit')).getAllByRole('checkbox').map((c) => c.getAttribute('aria-label'))).toEqual(['Coriander leaves', 'Cucumber', 'Onion']);
    expect(within(await section('Vegetables and fruit')).getAllByText('for Raita')).toHaveLength(3);
    const staples = screen.getByText('Usually at home (1)').closest('details')!;
    expect(staples.open).toBe(false);
    expect(within(staples).getByText('Jeera')).toBeInTheDocument();
  });

  it('keeps a tick through a reload and a new plan, for that week only', async () => {
    await save(week, 'Raita');
    await save(addWeeks(week, 1), 'Raita');
    render(<ShoppingPage />);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Onion' }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Onion' })).toBeChecked());
    expect(screen.getByText('1 of 4 ticked')).toBeInTheDocument();

    cleanup();
    await save(week, 'Bhindi Masala');
    render(<ShoppingPage />);
    expect(await screen.findByRole('checkbox', { name: 'Bhindi' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Onion' })).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: 'Next week' }));
    expect(await screen.findByRole('checkbox', { name: 'Curd' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Onion' })).not.toBeChecked();
  });

  it('follows the plan as it changes', async () => {
    await save(week, 'Papad');
    render(<ShoppingPage />);
    await screen.findByRole('checkbox', { name: 'Papad' });
    await act(() => save(week, 'Fryums'));
    expect(await screen.findByRole('checkbox', { name: 'Fryums' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Papad' })).not.toBeInTheDocument();
  });

  it('adds a line of the person\'s own, and removes it', async () => {
    await save(week, 'Papad');
    render(<ShoppingPage />);
    await userEvent.type(await screen.findByLabelText('Add to the list'), 'Dish soap{Enter}');
    expect(within(await section('Other')).getByRole('checkbox', { name: 'Dish soap' })).toBeInTheDocument();
    expect(screen.getByLabelText('Add to the list')).toHaveValue('');

    await userEvent.click(screen.getByRole('button', { name: 'Remove Dish soap' }));
    await waitFor(() => expect(screen.queryByText('Dish soap')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Remove Papad' })).not.toBeInTheDocument();
  });

  it('says so when an added line is on the list already, and brings one usually at home into the main list', async () => {
    await save(week, 'Raita');
    render(<><ShoppingPage /><Toaster /></>);
    await userEvent.type(await screen.findByLabelText('Add to the list'), 'ONION{Enter}');
    expect(await screen.findByText('Onion is already on the list')).toBeInTheDocument();
    expect((await db.shopping_lists.get(week))?.own ?? []).toEqual([]);

    await userEvent.type(screen.getByLabelText('Add to the list'), 'jeera{Enter}');
    expect(await within(await section('Other')).findByRole('checkbox', { name: 'Jeera' })).toBeInTheDocument();
  });

  it('moves a line to another shop group, and remembers it', async () => {
    await save(week, 'Raita');
    render(<ShoppingPage />);
    await userEvent.click(await screen.findByRole('combobox', { name: 'Move Curd' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Spices and groceries' }));

    expect(await within(await section('Spices and groceries')).findByText('Curd')).toBeInTheDocument();
    expect(await db.ingredients.get('curd')).toEqual({ key: 'curd', name: 'Curd', group: 'groceries' });
  });

  it('names dishes without ingredients, linking to their form', async () => {
    const id = await db.components.add({ name: 'Khichdi', part_id: 1, tags: {}, created_at: '' });
    await save(week, 'Papad', 'Khichdi');
    render(<ShoppingPage />);
    expect(await screen.findByRole('link', { name: 'Khichdi' })).toHaveAttribute('href', `/library#dish-${id}`);
  });

  it('plans an empty week from here, the week shown, and offers nothing for a past one', async () => {
    await db.app_state.update('app', { setup: 'done' });
    render(<ShoppingPage />);
    expect(await screen.findByText('Nothing planned for this week')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    expect(await screen.findByText(/No meals were planned/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Plan this week' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Next week' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next week' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Plan this week' }));
    expect(await section('Vegetables and fruit')).toBeInTheDocument();
    expect((await db.saved_plans.toArray()).map((p) => p.week_start)).toEqual([addWeeks(week, 1)]);
  });

  it('keeps the focus on the week button while the next week loads', async () => {
    render(<ShoppingPage />);
    const next = await screen.findByRole('button', { name: 'Next week' });
    await userEvent.click(next);
    await screen.findByText('Nothing planned for this week');
    expect(next).toBeInTheDocument();
    expect(next).toHaveFocus();
  });

  it('sends a library just created to guided setup, which plans its first week', async () => {
    render(<ShoppingPage />);
    expect(await screen.findByRole('link', { name: 'Plan your first week' })).toHaveAttribute('href', '/setup');
  });

  describe('sending the list', () => {
    const TEXT = expect.stringContaining('Spices and groceries\n- Papad');
    const withNavigator = (more: object) => vi.stubGlobal('navigator', Object.create(window.navigator, Object.fromEntries(Object.entries(more).map(([key, value]) => [key, { value }]))));

    it('copies it, with no Share button where the browser cannot share', async () => {
      await save(week, 'Papad');
      const writeText = vi.fn(async () => {});
      withNavigator({ clipboard: { writeText }, share: undefined });
      render(<><ShoppingPage /><Toaster /></>);
      (await screen.findByRole('button', { name: 'Copy' })).click();
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(TEXT));
      expect(await screen.findByText('List copied')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument();
    });

    it('shares it, does nothing when the share sheet is closed, and copies it when sharing fails', async () => {
      await save(week, 'Papad');
      const writeText = vi.fn(async () => {});
      const share = vi.fn(async () => {});
      withNavigator({ clipboard: { writeText }, share });
      render(<ShoppingPage />);
      const button = await screen.findByRole('button', { name: 'Share' });
      button.click();
      await waitFor(() => expect(share).toHaveBeenCalledWith({ title: 'Shopping list', text: TEXT }));

      share.mockRejectedValueOnce(new DOMException('closed', 'AbortError'));
      button.click();
      await waitFor(() => expect(share).toHaveBeenCalledTimes(2));
      expect(writeText).not.toHaveBeenCalled();

      share.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'));
      button.click();
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(TEXT));
    });
  });
});
