/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { legacyPartIds } from '@/db/parts';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import * as foodDb from '@/services/food-db'
import { DeleteConfirmStrip } from './DeleteConfirmStrip';

/** Clicks a delete once it is enabled: it waits for the rules it would break to be read. */
async function clickWhenReady(button: HTMLElement) {
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
}

let part = 0;
beforeEach(async () => {
  await Promise.all([db.components.clear(), db.rules.clear(), db.notices.clear()]);
  part = legacyPartIds((await ensurePartsAndTagGroups()).parts).base;
});
afterEach(() => cleanup());

const strip = (id: number, onDeleted = () => {}) =>
  <DeleteConfirmStrip componentName="Idli" componentId={id} onDeleted={onDeleted} onCancel={() => {}} />;

describe('DeleteConfirmStrip', () => {
  it('deletes the dish and shows no extra choices when no rule is ambiguous', async () => {
    const id = (await db.components.add({ name: 'Idli', part_id: part, tags: {}, created_at: '' } as never)) as number;
    const onDeleted = vi.fn();
    render(strip(id, onDeleted));
    expect(screen.queryByRole('radio')).toBeNull();
    await clickWhenReady(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(await db.components.get(id)).toBeUndefined();
  });

  it('lists a rule that cannot work without the dish; it is deleted by default', async () => {
    const id = (await db.components.add({ name: 'Idli', part_id: part, tags: {}, created_at: '' } as never)) as number;
    const rule = (await db.rules.add({ name: 'Idli daily', enabled: true, created_at: '', spec: { template: 'require', params: { match: { field: 'id', op: 'eq', value: id } } } } as never)) as number;
    render(strip(id));
    const asked = await screen.findByRole('group', { name: 'Idli daily' });
    expect(within(asked).getByRole('radio', { name: 'Delete rule' })).toBeChecked();
    await clickWhenReady(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await db.components.get(id)).toBeUndefined());
    expect(await db.rules.get(rule)).toBeUndefined();
  });

  it('keeps the rule switched off when asked to modify it', async () => {
    const id = (await db.components.add({ name: 'Idli', part_id: part, tags: {}, created_at: '' } as never)) as number;
    const rule = (await db.rules.add({ name: 'Idli daily', enabled: true, created_at: '', spec: { template: 'require', params: { match: { field: 'id', op: 'eq', value: id } } } } as never)) as number;
    render(strip(id));
    await userEvent.click(within(await screen.findByRole('group', { name: 'Idli daily' })).getByRole('radio', { name: 'Modify rule' }));
    await clickWhenReady(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await db.components.get(id)).toBeUndefined());
    expect(await db.rules.get(rule)).toMatchObject({ enabled: false });
  });
});

describe('DeleteConfirmStrip: reading the rules a delete affects', () => {
  it('keeps Delete disabled until the rules are read', async () => {
    const id = (await db.components.add({ name: 'Idli', part_id: part, tags: {}, created_at: '' } as never)) as number;
    let release!: (rules: []) => void;
    vi.spyOn(foodDb, 'previewDeleteComponent').mockReturnValue(new Promise((r) => { release = r; }));
    render(strip(id));
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    release([]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled());
    vi.restoreAllMocks();
  });

  it('shows an error and keeps Delete disabled when the rules cannot be read', async () => {
    const id = (await db.components.add({ name: 'Idli', part_id: part, tags: {}, created_at: '' } as never)) as number;
    vi.spyOn(foodDb, 'previewDeleteComponent').mockRejectedValue(new Error('boom'));
    render(strip(id));
    expect(await screen.findByText(/Could not check which rules/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    vi.restoreAllMocks();
  });
});
