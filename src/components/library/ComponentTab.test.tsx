/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { legacyPartIds, type LegacyParts } from '@/db/parts';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import { ComponentTab } from './ComponentTab';

let P: LegacyParts;
let SPICE: number;

beforeEach(async () => {
  await Promise.all([db.components.clear(), db.categories.clear(), db.rules.clear(), db.parts.clear(), db.tag_groups.clear()]);
  P = legacyPartIds((await ensurePartsAndTagGroups()).parts);
  // A tag group the user made: "Spice level" with Fiery and Mild.
  SPICE = (await db.tag_groups.add({ name: 'Spice level', position: 9, multiple: false, values: [{ id: 1, name: 'Fiery' }, { id: 2, name: 'Mild' }], created_at: '' })) as number;
});
afterEach(cleanup);

// Stored dishes carry `tags` only: none of the four old tag arrays.
const dish = (name: string, tags: Record<number, number[]>) =>
  ({ name, part_id: P.base, tags, created_at: '' }) as never;

const openFilters = () => userEvent.click(screen.getByRole('button', { name: /^Filters/ }));

describe('ComponentTab tag filters', () => {
  it('lists a chip per value of every tag group, the user made ones too, once the groups have loaded', async () => {
    await db.components.add(dish('Misal', { [SPICE]: [1] }));
    render(<ComponentTab partId={P.base} label="Base" />);

    // Before the lookup has loaded there are no groups to filter by.
    expect(screen.queryByRole('group', { name: 'Spice level' })).not.toBeInTheDocument();

    expect(await screen.findByText('Misal')).toBeInTheDocument();
    await openFilters();
    const spice = within(await screen.findByRole('group', { name: 'Spice level' }));
    expect(spice.getByRole('button', { name: 'Fiery' })).toBeInTheDocument();
    expect(spice.getByRole('button', { name: 'Mild' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Dietary' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Region' })).toBeInTheDocument();
  });

  it('keeps the dishes that carry the chosen value, and disables a value no dish would match', async () => {
    await db.components.add(dish('Misal', { [SPICE]: [1] }));
    await db.components.add(dish('Khichdi', { [SPICE]: [2] }));
    await db.components.add(dish('Plain Rice', {}));
    render(<ComponentTab partId={P.base} label="Base" />);

    await openFilters();
    const spice = within(await screen.findByRole('group', { name: 'Spice level' }));
    await waitFor(() => expect(screen.getByText('Misal')).toBeInTheDocument());
    await userEvent.click(spice.getByRole('button', { name: 'Fiery' }));

    expect(screen.getByText('Misal')).toBeInTheDocument();
    expect(screen.queryByText('Khichdi')).not.toBeInTheDocument();
    expect(screen.queryByText('Plain Rice')).not.toBeInTheDocument();
    expect(spice.getByRole('button', { name: 'Fiery' })).toHaveAttribute('aria-pressed', 'true');
    // Values of a group are ANDed, and no dish carries both Fiery and Mild.
    expect(spice.getByRole('button', { name: 'Mild' })).toBeDisabled();

    await userEvent.click(spice.getByRole('button', { name: 'Fiery' }));
    expect(screen.getByText('Plain Rice')).toBeInTheDocument();
  });

  it('names the chosen filters while closed, and takes them away one by one or together', async () => {
    await db.components.add(dish('Misal', { [SPICE]: [1] }));
    await db.components.add(dish('Khichdi', { [SPICE]: [2] }));
    render(<ComponentTab partId={P.base} label="Base" />);
    await screen.findByText('Khichdi');
    await openFilters();
    await userEvent.click(within(await screen.findByRole('group', { name: 'Spice level' })).getByRole('button', { name: 'Fiery' }));
    await userEvent.click(within(screen.getByRole('group', { name: 'Meal' })).getByRole('button', { name: 'lunch' }));
    await openFilters();

    expect(screen.queryByRole('group', { name: 'Spice level' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters (2)' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Khichdi')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove filter Spice level: Fiery' }));
    expect(screen.getByText('Khichdi')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove filter Meal: lunch' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.queryByRole('group', { name: 'Chosen filters' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
  });

  it('writes nothing to the stored dishes by filtering', async () => {
    const id = (await db.components.add(dish('Misal', { [SPICE]: [1] }))) as number;
    const before = JSON.stringify(await db.components.get(id));
    render(<ComponentTab partId={P.base} label="Base" />);
    await openFilters();
    await userEvent.click(within(await screen.findByRole('group', { name: 'Spice level' })).getByRole('button', { name: 'Fiery' }));
    expect(JSON.stringify(await db.components.get(id))).toBe(before);
  });
});
