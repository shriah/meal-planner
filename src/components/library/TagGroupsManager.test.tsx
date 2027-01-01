/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import * as tagDb from '@/services/tag-groups-db';
import { getTagGroups } from '@/services/parts-db';
import { LibraryLookupProvider, useLibraryLookup } from './LibraryLookup';
import { TagGroupsManager } from './TagGroupsManager';

/** Clicks a delete once it is enabled: it waits for the rules it would break to be read. */
async function clickWhenReady(button: HTMLElement) {
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
}

beforeEach(async () => {
  await Promise.all([db.components.clear(), db.categories.clear(), db.rules.clear(), db.parts.clear(), db.tag_groups.clear()]);
  await ensurePartsAndTagGroups();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function open() {
  await userEvent.click(screen.getByRole('button', { name: 'Manage Tag Groups' }));
  const sheet = within(await screen.findByRole('dialog'));
  await sheet.findByRole('group', { name: 'Dietary' });
  return sheet;
}

const section = (sheet: ReturnType<typeof within>, name: string) => within(sheet.getByRole('group', { name }));

async function spiceGroup() {
  const id = await tagDb.addTagGroup({ name: 'Spice level', multiple: false });
  const mild = await tagDb.addTagValue(id, 'Mild');
  const hot = await tagDb.addTagValue(id, 'Hot');
  return { id, mild, hot };
}

const dish = (name: string, tags: Record<number, number[]>) =>
  db.components.add({ name, part_id: 1, tags, dietary_tags: [], regional_tags: [], occasion_tags: [], created_at: '' } as never);

describe('TagGroupsManager', () => {
  it('creates a single group, then adds the values Mild and Hot', async () => {
    render(<TagGroupsManager />);
    const sheet = await open();

    await userEvent.type(sheet.getByRole('textbox', { name: 'New tag group name' }), 'Spice level');
    await userEvent.click(sheet.getByRole('button', { name: 'Add Tag Group' }));
    const spice = await sheet.findByRole('group', { name: 'Spice level' });
    expect(within(spice).getByRole('switch', { name: 'A dish can have several' })).toHaveAttribute('aria-checked', 'false');

    await userEvent.type(within(spice).getByRole('textbox', { name: 'New value for Spice level' }), 'Mild{Enter}');
    await within(spice).findByRole('listitem', { name: 'Spice level: Mild' });
    await userEvent.type(within(spice).getByRole('textbox', { name: 'New value for Spice level' }), 'Hot');
    await userEvent.click(within(spice).getByRole('button', { name: 'Add Value' }));
    await within(spice).findByRole('listitem', { name: 'Spice level: Hot' });

    const stored = (await getTagGroups()).find((g) => g.name === 'Spice level');
    expect(stored).toMatchObject({ multiple: false });
    expect(stored?.values.map((v) => v.name)).toEqual(['Mild', 'Hot']);
  });

  it('shows a refused new group name inline', async () => {
    render(<TagGroupsManager />);
    const sheet = await open();
    await userEvent.type(sheet.getByRole('textbox', { name: 'New tag group name' }), 'dietary{Enter}');
    expect(await sheet.findByText('There is already a tag group called dietary')).toBeInTheDocument();
  });

  it('toggles several-per-dish, and shows the refusal when a dish holds two values', async () => {
    const { id, mild, hot } = await spiceGroup();
    await tagDb.setTagGroupMultiple(id, true);
    await dish('Dal', { [id]: [mild, hot] });
    render(<TagGroupsManager />);
    const sheet = await open();

    const toggle = section(sheet, 'Spice level').getByRole('switch', { name: 'A dish can have several' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(toggle);
    expect(await sheet.findByText('1 dish has more than one Spice level')).toBeInTheDocument();
    expect((await getTagGroups()).find((g) => g.id === id)?.multiple).toBe(true);
  });

  it('renames a value on blur, and writes nothing when the name is unchanged', async () => {
    const { id, mild } = await spiceGroup();
    const rename = vi.spyOn(tagDb, 'renameTagValue');
    render(<TagGroupsManager />);
    const sheet = await open();

    const box = section(sheet, 'Spice level').getByRole('textbox', { name: 'Name of Spice level value Mild' });
    await userEvent.click(box);
    await userEvent.type(box, ' {Enter}');
    await userEvent.click(section(sheet, 'Spice level').getByRole('textbox', { name: 'Name of Spice level value Hot' }));
    expect(rename).not.toHaveBeenCalled();

    await userEvent.clear(box);
    await userEvent.type(box, 'Gentle{Enter}');
    await waitFor(async () => expect((await getTagGroups()).find((g) => g.id === id)?.values.find((v) => v.id === mild)?.name).toBe('Gentle'));
    expect(rename).toHaveBeenCalledTimes(1);
  });

  it('does not resend a refused rename on every blur', async () => {
    const { id, mild } = await spiceGroup();
    const rename = vi.spyOn(tagDb, 'renameTagValue');
    render(<TagGroupsManager />);
    const sheet = await open();
    const spice = section(sheet, 'Spice level');

    const box = spice.getByRole('textbox', { name: 'Name of Spice level value Mild' });
    await userEvent.clear(box);
    await userEvent.type(box, 'hot{Enter}');
    expect(await spice.findByText('There is already a value called hot')).toBeInTheDocument();
    await userEvent.click(box);
    await userEvent.tab();
    await userEvent.click(box);
    await userEvent.tab();
    expect(rename).toHaveBeenCalledTimes(1);
    expect((await getTagGroups()).find((g) => g.id === id)?.values.find((v) => v.id === mild)?.name).toBe('Mild');
  });

  it('asks before deleting a value held by two dishes, and removes it from them', async () => {
    const { id, mild, hot } = await spiceGroup();
    await dish('Dal', { [id]: [mild] });
    await dish('Rasam', { [id]: [mild] });
    await dish('Kadhi', { [id]: [hot] });
    render(<TagGroupsManager />);
    const sheet = await open();

    await userEvent.click(section(sheet, 'Spice level').getByRole('button', { name: 'Delete Spice level value Mild' }));
    expect(sheet.getByText(/Remove from 2 dishes\?/)).toBeInTheDocument();
    expect((await getTagGroups()).find((g) => g.id === id)?.values).toHaveLength(2);

    await clickWhenReady(sheet.getByRole('button', { name: 'Remove Mild' }));
    await waitFor(async () => expect((await getTagGroups()).find((g) => g.id === id)?.values.map((v) => v.name)).toEqual(['Hot']));
    expect((await db.components.toArray()).map((c) => c.tags?.[id])).toEqual([undefined, undefined, [hot]]);
  });

  it('keeps a value when the confirmation is declined, and deletes an unheld value without asking', async () => {
    const { id, mild } = await spiceGroup();
    await dish('Dal', { [id]: [mild] });
    render(<TagGroupsManager />);
    const sheet = await open();

    await userEvent.click(section(sheet, 'Spice level').getByRole('button', { name: 'Delete Spice level value Mild' }));
    await userEvent.click(sheet.getByRole('button', { name: 'Keep Mild' }));
    expect(sheet.queryByText(/Remove from/)).not.toBeInTheDocument();

    await userEvent.click(section(sheet, 'Spice level').getByRole('button', { name: 'Delete Spice level value Hot' }));
    await waitFor(async () => expect((await getTagGroups()).find((g) => g.id === id)?.values.map((v) => v.name)).toEqual(['Mild']));
  });

  it('asks before deleting a group that dishes hold', async () => {
    const { id, mild } = await spiceGroup();
    await dish('Dal', { [id]: [mild] });
    render(<TagGroupsManager />);
    const sheet = await open();

    await userEvent.click(section(sheet, 'Spice level').getByRole('button', { name: 'Delete Spice level' }));
    expect(sheet.getByText(/Remove from 1 dish\?/)).toBeInTheDocument();
    await clickWhenReady(sheet.getByRole('button', { name: 'Remove Spice level' }));
    await waitFor(async () => expect((await getTagGroups()).some((g) => g.id === id)).toBe(false));
    expect((await db.components.toArray())[0].tags?.[id]).toBeUndefined();
  });

  // Under the shared lookup, opened before it has loaded and after (as the library page opens it).
  function OpenWhenLoaded() {
    return useLibraryLookup().loaded ? <TagGroupsManager /> : null;
  }
  const loadOrders = [
    ['before the library lookup has loaded', () => <LibraryLookupProvider><TagGroupsManager /></LibraryLookupProvider>],
    ['after the library lookup has loaded', () => <LibraryLookupProvider><OpenWhenLoaded /></LibraryLookupProvider>],
  ] as const;

  for (const [order, ui] of loadOrders) {
    it(`deletes a starting group like any other, asking first when dishes hold it, opened ${order}`, async () => {
      const groups = await getTagGroups();
      const dietary = groups.find((g) => g.name === 'Dietary')!;
      const protein = groups.find((g) => g.name === 'Protein')!;
      await dish('Dal', { [dietary.id]: [1], [protein.id]: [2] });
      render(ui());
      await screen.findByRole('button', { name: 'Manage Tag Groups' });
      const sheet = await open();

      for (const name of ['Dietary', 'Protein', 'Region', 'Occasion']) {
        const button = section(sheet, name).getByRole('button', { name: `Delete ${name}` });
        expect(button).toBeEnabled();
        expect(button).not.toHaveAttribute('title');
      }
      await userEvent.click(section(sheet, 'Dietary').getByRole('button', { name: 'Delete Dietary' }));
      expect(sheet.getByText(/Remove from 1 dish\?/)).toBeInTheDocument();
      await clickWhenReady(sheet.getByRole('button', { name: 'Remove Dietary' }));
      await waitFor(async () => expect((await getTagGroups()).map((g) => g.name)).toEqual(['Protein', 'Region', 'Occasion']));
      expect((await db.components.toArray())[0].tags).toEqual({ [protein.id]: [2] });
    });
  }

  describe('both load orders: opened and closed without edits, nothing is written', () => {
    const spyAll = () =>
      (['addTagGroup', 'renameTagGroup', 'setTagGroupMultiple', 'deleteTagGroup', 'addTagValue', 'renameTagValue', 'deleteTagValue'] as const).map((name) =>
        vi.spyOn(tagDb, name),
      );

    async function openAndClose() {
      const sheet = await open();
      await userEvent.click(section(sheet, 'Dietary').getByRole('textbox', { name: 'Name of Dietary' }));
      await userEvent.click(section(sheet, 'Protein').getByRole('textbox', { name: 'Name of Protein' }));
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }

    it('opened before the library lookup has loaded', async () => {
      const before = await getTagGroups();
      const spies = spyAll();
      render(<LibraryLookupProvider><TagGroupsManager /></LibraryLookupProvider>);
      await openAndClose();
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
      expect(await getTagGroups()).toEqual(before);
    });

    it('opened after the library lookup has loaded', async () => {
      const before = await getTagGroups();
      const spies = spyAll();
      function OpenWhenLoaded() {
        return useLibraryLookup().loaded ? <TagGroupsManager /> : null;
      }
      render(<LibraryLookupProvider><OpenWhenLoaded /></LibraryLookupProvider>);
      await screen.findByRole('button', { name: 'Manage Tag Groups' });
      await openAndClose();
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
      expect(await getTagGroups()).toEqual(before);
    });
  });
});

describe('TagGroupsManager: rules a delete would break', () => {
  const requireTag = async (value: string) =>
    (await db.rules.add({ name: 'Needs mild', enabled: true, created_at: '', spec: { template: 'require', params: { match: { field: 'tags', op: 'has', value } } } } as never)) as number;

  function OpenWhenLoaded() {
    return useLibraryLookup().loaded ? <TagGroupsManager /> : null;
  }

  it.each([
    ['before the library has loaded', () => <TagGroupsManager />],
    ['once the library has loaded', () => <LibraryLookupProvider><OpenWhenLoaded /></LibraryLookupProvider>],
  ])('asks about a rule even for a value no dish holds, and deletes it by default, %s', async (_when, view) => {
    const { id, mild } = await spiceGroup();
    const rule = await requireTag(`${id}:${mild}`);
    render(view());
    await screen.findByRole('button', { name: 'Manage Tag Groups' });
    const sheet = await open();
    await userEvent.click(section(sheet, 'Spice level').getByRole('button', { name: 'Delete Spice level value Mild' }));

    const asked = await sheet.findByRole('group', { name: 'Needs mild' });
    expect(within(asked).getByRole('radio', { name: 'Delete rule' })).toBeChecked();
    await clickWhenReady(sheet.getByRole('button', { name: 'Remove Mild' }));
    await waitFor(async () => expect((await getTagGroups()).find((g) => g.id === id)?.values.map((v) => v.name)).toEqual(['Hot']));
    expect(await db.rules.get(rule)).toBeUndefined();
  });

  it('passes "Modify rule" when deleting a group', async () => {
    const { id, mild } = await spiceGroup();
    const rule = await requireTag(`${id}:${mild}`);
    render(<TagGroupsManager />);
    const sheet = await open();
    await userEvent.click(section(sheet, 'Spice level').getByRole('button', { name: 'Delete Spice level' }));
    await userEvent.click(within(await sheet.findByRole('group', { name: 'Needs mild' })).getByRole('radio', { name: 'Modify rule' }));
    await clickWhenReady(sheet.getByRole('button', { name: 'Remove Spice level' }));
    await waitFor(async () => expect((await getTagGroups()).some((g) => g.id === id)).toBe(false));
    expect(await db.rules.get(rule)).toMatchObject({ enabled: false });
  });
});

describe('TagGroupsManager: reading the rules a delete affects', () => {
  it('shows the confirmation at once for a held value, with Remove disabled until the rules are read', async () => {
    const { id, mild } = await spiceGroup();
    await dish('Dal', { [id]: [mild] });
    let release!: (rules: []) => void;
    vi.spyOn(tagDb, 'previewDeleteTagValue').mockReturnValue(new Promise((r) => { release = r; }));
    render(<TagGroupsManager />);
    const sheet = await open();
    await userEvent.click(section(sheet, 'Spice level').getByRole('button', { name: 'Delete Spice level value Mild' }));
    expect(sheet.getByText(/Remove from 1 dish\?/)).toBeInTheDocument();
    expect(sheet.getByRole('button', { name: 'Remove Mild' })).toBeDisabled();
    release([]);
    await waitFor(() => expect(sheet.getByRole('button', { name: 'Remove Mild' })).toBeEnabled());
  });

  it('shows an error and keeps Remove disabled when the rules cannot be read, for a held and an unheld value', async () => {
    const { id, mild } = await spiceGroup();
    await dish('Dal', { [id]: [mild] });
    vi.spyOn(tagDb, 'previewDeleteTagValue').mockRejectedValue(new Error('boom'));
    render(<TagGroupsManager />);
    const sheet = await open();
    await userEvent.click(section(sheet, 'Spice level').getByRole('button', { name: 'Delete Spice level value Mild' }));
    expect(await sheet.findByText(/Could not check which rules/)).toBeInTheDocument();
    expect(sheet.getByRole('button', { name: 'Remove Mild' })).toBeDisabled();
    await userEvent.click(section(sheet, 'Spice level').getByRole('button', { name: 'Delete Spice level value Hot' }));
    expect(await sheet.findByRole('button', { name: 'Remove Hot' })).toBeDisabled();
    expect((await getTagGroups()).find((g) => g.id === id)?.values).toHaveLength(2);
  });
});
