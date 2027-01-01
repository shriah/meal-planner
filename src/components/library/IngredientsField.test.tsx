/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLiveQuery } from 'dexie-react-hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import * as foodDb from '@/services/food-db';
import { ComponentForm } from './ComponentForm';
import { LibraryLookupProvider, useLibraryLookup } from './LibraryLookup';

let part: number;
const box = () => screen.findByLabelText('Ingredients');
const chips = () => screen.queryAllByRole('button', { name: /^Remove / }).map((b) => b.getAttribute('aria-label')!.slice('Remove '.length));

function Edit({ id }: { id: number }) {
  const component = useLiveQuery(() => db.components.get(id), [id]);
  return component ? <ComponentForm component={component} partId={component.part_id} mode="edit" onSave={() => {}} onDiscard={() => {}} /> : null;
}
function OpenWhenLoaded({ id }: { id: number }) {
  return useLibraryLookup().loaded ? <Edit id={id} /> : null;
}
/** The form opened before the library has loaded, and after (as the library page does). */
const ORDERS: [string, (id: number) => void][] = [
  ['before the library loads', (id) => { render(<Edit id={id} />); }],
  ['once the library has loaded', (id) => { render(<LibraryLookupProvider><OpenWhenLoaded id={id} /></LibraryLookupProvider>); }],
];

const save = async () => {
  const saved = vi.spyOn(foodDb, 'saveComponent');
  const button = await screen.findByRole('button', { name: 'Save dish' });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  await saved.mock.results[0].value;
  const record = saved.mock.calls[0][1];
  saved.mockRestore();
  return record;
};

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  part = (await ensurePartsAndTagGroups()).parts[0].id;
  await db.ingredients.add({ key: 'curryleaves', name: 'Curry leaves', group: 'vegetables' });
  await foodDb.saveComponent(undefined, { name: 'Rasam', part_id: part, tags: {}, ingredients: ['Tamarind'] });
});
afterEach(cleanup);

const dish = (more: object = {}) => foodDb.saveComponent(undefined, { name: 'Sambar', part_id: part, tags: {}, ...more });

describe.each(ORDERS)('ingredients on the dish form, opened %s', (_, open) => {
  it('a save with no edits writes no ingredients and leaves the stored dish as it was', async () => {
    const id = await dish({ ingredients: ['curryLEAVES', 'Tomato'] });
    const before = await db.components.get(id);
    open(id);
    await box();
    expect(chips()).toEqual(['curryLEAVES', 'Tomato']);
    expect(await save()).not.toHaveProperty('ingredients');
    expect({ ...(await db.components.get(id)), frequency: undefined }).toEqual({ ...before, frequency: undefined });
  });

  it('a dish without ingredients is not given an empty list', async () => {
    const id = await dish();
    open(id);
    await box();
    expect(await save()).not.toHaveProperty('ingredients');
    expect(await db.components.get(id)).not.toHaveProperty('ingredients');
  });

  it('adds names by Enter and comma, suggests names in use, removes one, and saves text not added yet', async () => {
    const id = await dish({ ingredients: ['Tomato'] });
    open(id);
    await screen.findByRole('button', { name: 'Remove Tomato' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save dish' })).toBeEnabled());
    await userEvent.type(await box(), 'CURRYleaves{Enter}');
    await userEvent.type(await box(), 'tama');
    await userEvent.click(await screen.findByRole('button', { name: 'Tamarind' }));
    expect(await box()).toHaveValue('');
    await userEvent.type(await box(), 'Toor dal, tomato, Drum');
    expect(chips()).toEqual(['Tomato', 'Curry leaves', 'Tamarind', 'Toor dal']);
    expect(await box()).toHaveValue('Drum');
    await userEvent.click(screen.getByRole('button', { name: 'Remove Tomato' }));
    await save();
    expect((await db.components.get(id))!.ingredients).toEqual(['Curry leaves', 'Tamarind', 'Toor dal', 'Drum']);
  });
});

it('a new dish stores its ingredients', async () => {
  render(<ComponentForm partId={part} mode="add" onSave={() => {}} onDiscard={() => {}} />);
  await userEvent.type(await screen.findByLabelText('Name'), 'Khichdi');
  await userEvent.type(await box(), 'Rice, Moong dal');
  await save();
  expect((await db.components.toArray()).find((c) => c.name === 'Khichdi')!.ingredients).toEqual(['Rice', 'Moong dal']);
});
