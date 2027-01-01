/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toaster } from 'sonner';
import { db } from '@/db/client';
import { legacyPartIds, type LegacyParts } from '@/db/parts';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import * as categoryDb from '@/services/category-db';
import { addCategory, getCategoriesByPart } from '@/services/category-db';
import { addPart } from '@/services/parts-edit';
import { ComponentLibrary } from './ComponentLibrary';

/** Clicks a delete once it is enabled: it waits for the rules it would break to be read. */
async function clickWhenReady(button: HTMLElement) {
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
}

afterEach(() => {
  cleanup();
});

let P: LegacyParts;

beforeEach(async () => {
  await db.categories.clear();
  await db.components.clear();
  await db.rules.clear();
  await db.parts.clear();
  P = legacyPartIds((await ensurePartsAndTagGroups()).parts);
});

/** The open sheet: its part tabs share names with the library's. */
async function openManager() {
  await userEvent.click(screen.getByRole('button', { name: 'Manage Categories' }));
  return within(await screen.findByRole('dialog'));
}

async function seedCategories() {
  await addCategory({ part_id: P.base, name: 'Rice-based' });
  await addCategory({ part_id: P.base, name: 'Bread-based' });
  await addCategory({ part_id: P.extra, name: 'Liquid' });
  await addCategory({ part_id: P.extra, name: 'Crunchy' });

  await db.components.add({
    name: 'Rasam',
    part_id: P.extra, tags: {},
    category_id: 3,
    created_at: new Date().toISOString(),
  });
}

describe('CategoryManager', () => {
  it('exposes Manage Categories from the library header and shows a tab per part in the sheet', async () => {
    await seedCategories();
    await addPart('Dessert');

    render(
      <>
        <ComponentLibrary />
        <Toaster />
      </>,
    );

    const sheet = await openManager();

    expect(sheet.getByRole('heading', { name: 'Manage Categories' })).toBeInTheDocument();
    await waitFor(() => expect(sheet.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Base', 'Curry', 'Subzi', 'Extras', 'Dessert']));
    expect(sheet.getByRole('tab', { name: 'Base' })).toHaveAttribute('data-state', 'active');
    expect(await sheet.findByRole('listitem', { name: 'Rice-based' })).toBeInTheDocument();
    expect(sheet.queryByRole('listitem', { name: 'Liquid' })).not.toBeInTheDocument();

    await userEvent.click(sheet.getByRole('tab', { name: 'Extras' }));

    expect(sheet.getByRole('tab', { name: 'Extras' })).toHaveAttribute('data-state', 'active');
    expect(sheet.getByRole('listitem', { name: 'Liquid' })).toBeInTheDocument();
  });

  it('adds a category to a part the user made', async () => {
    const dessert = await addPart('Dessert');
    render(
      <>
        <ComponentLibrary />
        <Toaster />
      </>,
    );
    const sheet = await openManager();
    await userEvent.click(await sheet.findByRole('tab', { name: 'Dessert' }));
    expect(sheet.getByText('No categories yet')).toBeInTheDocument();

    await userEvent.click(sheet.getByRole('button', { name: 'Add Category' }));
    await userEvent.type(sheet.getByLabelText('New Dessert category name'), 'Cold{Enter}');

    await waitFor(async () => expect((await getCategoriesByPart(dessert)).map((c) => c.name)).toEqual(['Cold']));
    expect(await sheet.findByRole('listitem', { name: 'Cold' })).toBeInTheDocument();
  });

  it('supports inline add and rename flows with Add Category, Save Name, and Stop Renaming', async () => {
    await seedCategories();

    render(
      <>
        <ComponentLibrary />
        <Toaster />
      </>,
    );

    const sheet = await openManager();

    await userEvent.click(await sheet.findByRole('button', { name: 'Add Category' }));

    const addInput = sheet.getByLabelText('New Base category name');
    const addSave = sheet.getByRole('button', { name: 'Add Category' });
    expect(addSave).toBeDisabled();

    await userEvent.type(addInput, 'Rice-based');
    expect(screen.getByText('Enter a unique category name.')).toBeInTheDocument();
    expect(addSave).toBeDisabled();

    await userEvent.clear(addInput);
    await userEvent.type(addInput, 'Millet-based');
    await userEvent.click(addSave);

    await waitFor(async () => {
      const baseCategories = await getCategoriesByPart(P.base);
      expect(baseCategories.map((category) => category.name)).toContain('Millet-based');
    });

    // The waitFor above checks the DB; the row only renders once the live query re-emits.
    const milletRow = await screen.findByRole('listitem', { name: 'Millet-based' });
    await userEvent.click(within(milletRow).getByRole('button', { name: 'Rename Category' }));

    const renameInput = within(milletRow).getByLabelText('Rename Millet-based');
    await userEvent.clear(renameInput);
    await userEvent.type(renameInput, 'Flatbread-based');
    await userEvent.click(within(milletRow).getByRole('button', { name: 'Save Name' }));

    await waitFor(async () => {
      const baseCategories = await getCategoriesByPart(P.base);
      expect(baseCategories.map((category) => category.name)).toContain('Flatbread-based');
    });

    const breadRow = screen.getByRole('listitem', { name: 'Bread-based' });
    await userEvent.click(within(breadRow).getByRole('button', { name: 'Rename Category' }));
    expect(within(breadRow).getByRole('button', { name: 'Stop Renaming' })).toBeInTheDocument();
  });

  it('writes nothing when a rename keeps the shown name', async () => {
    await seedCategories();
    const rename = vi.spyOn(categoryDb, 'renameCategory');
    try {
      render(<><ComponentLibrary /><Toaster /></>);
      await openManager();
      const row = await screen.findByRole('listitem', { name: 'Rice-based' });
      await userEvent.click(within(row).getByRole('button', { name: 'Rename Category' }));
      const input = within(row).getByLabelText('Rename Rice-based');
      await userEvent.type(input, '  ');
      await userEvent.click(within(row).getByRole('button', { name: 'Save Name' }));

      await waitFor(() => expect(within(screen.getByRole('listitem', { name: 'Rice-based' })).queryByLabelText('Rename Rice-based')).not.toBeInTheDocument());
      expect(rename).not.toHaveBeenCalled();
    } finally {
      rename.mockRestore();
    }
  });

  it('routes delete through destructive confirmation that says cleanup is automatic', async () => {
    await seedCategories();

    render(
      <>
        <ComponentLibrary />
        <Toaster />
      </>,
    );

    const sheet = await openManager();
    await userEvent.click(await sheet.findByRole('tab', { name: 'Extras' }));

    const liquidRow = await screen.findByRole('listitem', { name: 'Liquid' });
    await userEvent.click(within(liquidRow).getByRole('button', { name: 'Delete Category' }));

    expect(screen.getByText('Delete category: Delete “Liquid”? Components and rules that use it will be cleaned up automatically.')).toBeInTheDocument();

    await clickWhenReady(screen.getByRole('button', { name: 'Delete Liquid cleanup is automatic' }));

    await waitFor(async () => {
      const extraCategories = await getCategoriesByPart(P.extra);
      expect(extraCategories.map((category) => category.name)).not.toContain('Liquid');
    });
  });

  it('renders loading placeholders and the empty-state copy required by the UI spec', async () => {
    render(
      <>
        <ComponentLibrary />
        <Toaster />
      </>,
    );

    const sheet = await openManager();

    expect(sheet.getByRole('heading', { name: 'Manage Categories' })).toBeInTheDocument();
    expect(await sheet.findByText('No categories yet')).toBeInTheDocument();
    expect(screen.getByText('Add a category to make it available in components, rules, and generator matching.')).toBeInTheDocument();
  });
});

describe('CategoryManager: rules a delete would break', () => {
  it('lists a pairing rule that would be left empty, and keeps it switched off when asked to modify', async () => {
    await seedCategories();
    const liquid = (await db.categories.toArray()).find((c) => c.name === 'Liquid')!.id;
    const rule = (await db.rules.add({ name: 'Liquid only', enabled: true, created_at: '', spec: { template: 'pairs_with', params: { match: { field: 'frequency', op: 'eq', value: 'rare' }, categories: [liquid] } } } as never)) as number;
    render(<><ComponentLibrary /><Toaster /></>);
    const sheet = await openManager();
    await userEvent.click(await sheet.findByRole('tab', { name: 'Extras' }));
    await userEvent.click(within(await screen.findByRole('listitem', { name: 'Liquid' })).getByRole('button', { name: 'Delete Category' }));

    const asked = await screen.findByRole('group', { name: 'Liquid only' });
    expect(within(asked).getByRole('radio', { name: 'Delete rule' })).toBeChecked();
    await userEvent.click(within(asked).getByRole('radio', { name: 'Modify rule' }));
    await clickWhenReady(screen.getByRole('button', { name: 'Delete Liquid cleanup is automatic' }));

    await waitFor(async () => expect((await getCategoriesByPart(P.extra)).map((c) => c.name)).not.toContain('Liquid'));
    expect(await db.rules.get(rule)).toMatchObject({ enabled: false });
  });

  it('shows no extra choices when no rule is ambiguous', async () => {
    await seedCategories();
    render(<><ComponentLibrary /><Toaster /></>);
    const sheet = await openManager();
    await userEvent.click(await sheet.findByRole('tab', { name: 'Extras' }));
    await userEvent.click(within(await screen.findByRole('listitem', { name: 'Liquid' })).getByRole('button', { name: 'Delete Category' }));
    await screen.findByRole('button', { name: 'Delete Liquid cleanup is automatic' });
    expect(screen.queryByRole('radio')).toBeNull();
  });
});

describe('CategoryManager: reading the rules a delete affects', () => {
  it('keeps Delete disabled when the rules cannot be read', async () => {
    await seedCategories();
    vi.spyOn(categoryDb, 'previewDeleteCategory').mockRejectedValue(new Error('boom'));
    render(<><ComponentLibrary /><Toaster /></>);
    const sheet = await openManager();
    await userEvent.click(await sheet.findByRole('tab', { name: 'Extras' }));
    await userEvent.click(within(await screen.findByRole('listitem', { name: 'Liquid' })).getByRole('button', { name: 'Delete Category' }));
    expect(await screen.findByText(/Could not check which rules/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Liquid cleanup is automatic' })).toBeDisabled();
    vi.restoreAllMocks();
  });
});
