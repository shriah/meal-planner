/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { legacyPartIds, type LegacyParts } from '@/db/parts';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import { getParts } from '@/services/parts-db';
import * as partsEdit from '@/services/parts-edit';
import { addPart } from '@/services/parts-edit';
import { LibraryLookupProvider, useLibraryLookup } from './LibraryLookup';
import { PartsManager } from './PartsManager';

/** Clicks a delete once it is enabled: it waits for the rules it would break to be read. */
async function clickWhenReady(button: HTMLElement) {
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
}

let P: LegacyParts;

beforeEach(async () => {
  await Promise.all([db.components.clear(), db.categories.clear(), db.rules.clear(), db.parts.clear()]);
  P = legacyPartIds((await ensurePartsAndTagGroups()).parts);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Opens the manager and returns the sheet, once the parts are listed. */
async function open() {
  await userEvent.click(screen.getByRole('button', { name: 'Manage Parts' }));
  const sheet = within(await screen.findByRole('dialog'));
  await sheet.findByRole('listitem', { name: 'Base' });
  return sheet;
}

const row = (sheet: ReturnType<typeof within>, name: string) => sheet.getByRole('listitem', { name });

describe('PartsManager', () => {
  // Under the shared lookup, opened before it has loaded and after (as the library page opens it).
  function OpenWhenLoaded() {
    return useLibraryLookup().loaded ? <PartsManager /> : null;
  }
  const loadOrders = [
    ['before the library lookup has loaded', () => <LibraryLookupProvider><PartsManager /></LibraryLookupProvider>],
    ['after the library lookup has loaded', () => <LibraryLookupProvider><OpenWhenLoaded /></LibraryLookupProvider>],
  ] as const;

  for (const [order, ui] of loadOrders) {
    it(`deletes an empty starting part like any other and gives the dish count for one with dishes, opened ${order}`, async () => {
      await db.components.add({ name: 'Rice', part_id: P.base, tags: {}, created_at: '' });
      render(ui());
      await screen.findByRole('button', { name: 'Manage Parts' });
      const sheet = await open();

      expect(sheet.getAllByRole('listitem').map((r) => r.getAttribute('aria-label'))).toEqual(['Base', 'Curry', 'Subzi', 'Extras']);
      const base = within(row(sheet, 'Base')).getByRole('button', { name: 'Delete Base' });
      expect(base).toBeDisabled();
      expect(base).toHaveAttribute('title', 'Move or delete its 1 dish first');
      const curry = within(row(sheet, 'Curry')).getByRole('button', { name: 'Delete Curry' });
      expect(curry).toBeEnabled();
      expect(curry).not.toHaveAttribute('title');

      await userEvent.click(curry);
      await clickWhenReady(sheet.getByRole('button', { name: 'Delete part Curry' }));
      await waitFor(async () => expect((await getParts()).map((p) => p.name)).toEqual(['Base', 'Subzi', 'Extras']));
    });
  }

  it('gives the dish count as the reason a part with dishes cannot be deleted, and deletes an empty one', async () => {
    const dessert = await addPart('Dessert');
    await addPart('Drinks');
    await db.components.add({ name: 'Kulfi', part_id: dessert, tags: {}, created_at: '' });
    render(<PartsManager />);
    const sheet = await open();

    const remove = within(await sheet.findByRole('listitem', { name: 'Dessert' })).getByRole('button', { name: 'Delete Dessert' });
    expect(remove).toBeDisabled();
    expect(remove).toHaveAttribute('title', 'Move or delete its 1 dish first');

    await userEvent.click(within(row(sheet, 'Drinks')).getByRole('button', { name: 'Delete Drinks' }));
    await clickWhenReady(sheet.getByRole('button', { name: 'Delete part Drinks' }));

    await waitFor(async () => expect((await getParts()).map((p) => p.name)).not.toContain('Drinks'));
  });

  it('moves a part up and down', async () => {
    render(<PartsManager />);
    const sheet = await open();

    expect(within(row(sheet, 'Base')).getByRole('button', { name: 'Move Base up' })).toBeDisabled();
    expect(within(row(sheet, 'Extras')).getByRole('button', { name: 'Move Extras down' })).toBeDisabled();
    await userEvent.click(within(row(sheet, 'Curry')).getByRole('button', { name: 'Move Curry up' }));

    await waitFor(async () => expect((await getParts()).map((p) => p.id)).toEqual([P.curry, P.base, P.subzi, P.extra]));
    await waitFor(() => expect(sheet.getAllByRole('listitem').map((r) => r.getAttribute('aria-label'))).toEqual(['Curry', 'Base', 'Subzi', 'Extras']));

    await userEvent.click(within(row(sheet, 'Curry')).getByRole('button', { name: 'Move Curry down' }));
    await waitFor(async () => expect((await getParts()).map((p) => p.id)).toEqual([P.base, P.curry, P.subzi, P.extra]));
  });

  it('keeps a part varied across the week with its switch', async () => {
    render(<PartsManager />);
    const sheet = await open();

    const extras = within(row(sheet, 'Extras')).getByRole('switch', { name: 'Keep this part varied across the week' });
    expect(extras).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(extras);

    await waitFor(async () => expect((await db.parts.get(P.extra))?.varied).toBe(true));
    await waitFor(() => expect(extras).toHaveAttribute('aria-checked', 'true'));
  });

  it('renames a part on Enter or blur, and writes nothing when the name is unchanged', async () => {
    const rename = vi.spyOn(partsEdit, 'renamePart');
    render(<PartsManager />);
    const sheet = await open();

    const curry = within(row(sheet, 'Curry')).getByRole('textbox', { name: 'Name of Curry' });
    await userEvent.click(curry);
    await userEvent.type(curry, ' {Enter}');
    await userEvent.click(within(row(sheet, 'Base')).getByRole('textbox', { name: 'Name of Base' }));
    expect(rename).not.toHaveBeenCalled();

    await userEvent.clear(curry);
    await userEvent.type(curry, 'Gravy{Enter}');
    await userEvent.tab();

    await waitFor(async () => expect((await db.parts.get(P.curry))?.name).toBe('Gravy'));
    expect(rename).toHaveBeenCalledTimes(1);
    expect(rename).toHaveBeenCalledWith(P.curry, 'Gravy');
  });

  it('shows the service message beside the part when a rename is refused', async () => {
    render(<PartsManager />);
    const sheet = await open();

    const curry = within(row(sheet, 'Curry')).getByRole('textbox', { name: 'Name of Curry' });
    await userEvent.clear(curry);
    await userEvent.type(curry, 'base{Enter}');

    expect(await within(row(sheet, 'Curry')).findByText('There is already a part called base')).toBeInTheDocument();
    expect((await db.parts.get(P.curry))?.name).toBe('Curry');
  });

  it('adds a part from the last row, and shows a refused name there', async () => {
    render(<PartsManager />);
    const sheet = await open();

    await userEvent.type(sheet.getByRole('textbox', { name: 'New part name' }), 'Curry{Enter}');
    expect(await sheet.findByText('There is already a part called Curry')).toBeInTheDocument();

    await userEvent.clear(sheet.getByRole('textbox', { name: 'New part name' }));
    await userEvent.type(sheet.getByRole('textbox', { name: 'New part name' }), 'Dessert');
    await userEvent.click(sheet.getByRole('button', { name: 'Add Part' }));

    expect(await sheet.findByRole('listitem', { name: 'Dessert' })).toBeInTheDocument();
    expect((await getParts()).at(-1)).toMatchObject({ name: 'Dessert', varied: true });
  });

  describe('both load orders: opened and closed without edits, nothing is written', () => {
    const spyAll = () => [
      vi.spyOn(partsEdit, 'addPart'),
      vi.spyOn(partsEdit, 'renamePart'),
      vi.spyOn(partsEdit, 'movePart'),
      vi.spyOn(partsEdit, 'setPartVaried'),
      vi.spyOn(partsEdit, 'deletePart'),
    ];

    async function openAndClose() {
      const sheet = await open();
      // Focus a name and leave it, as a user looking around would.
      await userEvent.click(within(row(sheet, 'Curry')).getByRole('textbox', { name: 'Name of Curry' }));
      await userEvent.click(within(row(sheet, 'Base')).getByRole('textbox', { name: 'Name of Base' }));
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }

    it('opened before the library lookup has loaded', async () => {
      const spies = spyAll();
      render(<LibraryLookupProvider><PartsManager /></LibraryLookupProvider>);
      await openAndClose();
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
      expect((await getParts()).map((p) => p.name)).toEqual(['Base', 'Curry', 'Subzi', 'Extras']);
    });

    it('opened after the library lookup has loaded', async () => {
      const spies = spyAll();
      // As on the library page: the shared lookup has loaded before the manager opens.
      function OpenWhenLoaded() {
        return useLibraryLookup().loaded ? <PartsManager /> : null;
      }
      render(<LibraryLookupProvider><OpenWhenLoaded /></LibraryLookupProvider>);
      await screen.findByRole('button', { name: 'Manage Parts' });
      await openAndClose();
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
      expect((await getParts()).map((p) => p.name)).toEqual(['Base', 'Curry', 'Subzi', 'Extras']);
    });
  });
});

describe('PartsManager: rules a delete would break', () => {
  const askRule = async (partId: number) =>
    (await db.rules.add({ name: 'Dessert only', enabled: true, created_at: '', spec: { template: 'require', params: { match: { field: 'part', op: 'eq', value: partId } } } } as never)) as number;

  function OpenWhenLoaded() {
    return useLibraryLookup().loaded ? <PartsManager /> : null;
  }

  it.each([
    ['before the library has loaded', () => <PartsManager />],
    ['once the library has loaded', () => <LibraryLookupProvider><OpenWhenLoaded /></LibraryLookupProvider>],
  ])('lists a rule it would leave unable to work, and deletes it by default, %s', async (_when, view) => {
    const dessert = await addPart('Dessert');
    const rule = await askRule(dessert);
    render(view());
    await screen.findByRole('button', { name: 'Manage Parts' });
    const sheet = await open();
    await userEvent.click(within(row(sheet, 'Dessert')).getByRole('button', { name: 'Delete Dessert' }));

    const asked = await sheet.findByRole('group', { name: 'Dessert only' });
    expect(within(asked).getByRole('radio', { name: 'Delete rule' })).toBeChecked();
    await clickWhenReady(sheet.getByRole('button', { name: 'Delete part Dessert' }));
    await waitFor(async () => expect((await getParts()).map((p) => p.name)).not.toContain('Dessert'));
    expect(await db.rules.get(rule)).toBeUndefined();
  });

  it('passes "Modify rule" as the decision, keeping the rule switched off', async () => {
    const dessert = await addPart('Dessert');
    const rule = await askRule(dessert);
    render(<PartsManager />);
    const sheet = await open();
    await userEvent.click(within(row(sheet, 'Dessert')).getByRole('button', { name: 'Delete Dessert' }));
    await userEvent.click(within(await sheet.findByRole('group', { name: 'Dessert only' })).getByRole('radio', { name: 'Modify rule' }));
    await clickWhenReady(sheet.getByRole('button', { name: 'Delete part Dessert' }));
    await waitFor(async () => expect((await getParts()).map((p) => p.name)).not.toContain('Dessert'));
    expect(await db.rules.get(rule)).toMatchObject({ enabled: false });
  });

  it('shows no extra choices when no rule is ambiguous', async () => {
    await addPart('Dessert');
    render(<PartsManager />);
    const sheet = await open();
    await userEvent.click(within(row(sheet, 'Dessert')).getByRole('button', { name: 'Delete Dessert' }));
    await sheet.findByRole('button', { name: 'Delete part Dessert' });
    expect(sheet.queryByRole('radio')).toBeNull();
  });
});

describe('PartsManager: reading the rules a delete affects', () => {
  it('keeps Delete disabled while they are read, and when they cannot be read', async () => {
    await addPart('Dessert');
    vi.spyOn(partsEdit, 'previewDeletePart').mockRejectedValue(new Error('boom'));
    render(<PartsManager />);
    const sheet = await open();
    await userEvent.click(within(row(sheet, 'Dessert')).getByRole('button', { name: 'Delete Dessert' }));
    expect(await sheet.findByText(/Could not check which rules/)).toBeInTheDocument();
    expect(sheet.getByRole('button', { name: 'Delete part Dessert' })).toBeDisabled();
  });
});
