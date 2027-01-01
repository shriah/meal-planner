/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { seedIndianLibrary } from '@/test/indian-library';
import { saveWeekPlan } from '@/services/plan-db';
import { listenForRestore } from '@/services/restored';
import { takeSnapshot } from '@/services/snapshot';
import { BackupSection } from './BackupSection';
import { SettingsLink } from './SettingsLink';

const reload = vi.fn();
const file = (text: string) => new File([text], 'backup.json', { type: 'application/json' });
const choose = (text: string) => userEvent.upload(screen.getByLabelText('Backup file'), file(text));
const dishNames = async () => (await db.components.toArray()).map((c) => c.name);

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  await Promise.all(db.tables.map((t) => t.clear()));
  await seedIndianLibrary();
  await saveWeekPlan('2026-01-05', { slots: [] }, {});
  vi.spyOn(window.location, 'reload').mockImplementation(reload);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  reload.mockReset();
});

describe('BackupSection', () => {
  it('saves everything to a dated file and remembers when', async () => {
    let saved: Blob | undefined;
    let name = '';
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { saved = blob as Blob; return 'blob:x'; });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { name = this.download; });
    render(<BackupSection />);
    expect(screen.getByText('No backup yet.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Save to a file' }));

    expect(await screen.findByText(/^Last backup: /)).toBeInTheDocument();
    expect(name).toMatch(/^food-planner-backup-\d{4}-\d\d-\d\d\.json$/);
    expect(JSON.parse(await saved!.text()).tables).toEqual((await takeSnapshot()).tables);
  });

  it('shows what a file holds, and changes nothing until confirmed', async () => {
    const text = JSON.stringify(await takeSnapshot());
    const dishes = await db.components.count();
    await db.components.clear();
    render(<BackupSection />);

    await choose(text);
    const panel = await screen.findByRole('group', { name: 'Restore this backup?' });
    expect(panel).toHaveTextContent(new RegExp(`It holds ${dishes} dishes, \\d+ rules and 1 planned week\\.`));
    expect(panel).toHaveTextContent('replaces everything here now: 0 dishes');

    await userEvent.click(within(panel).getByRole('button', { name: 'Cancel' }));
    expect(panel).not.toBeInTheDocument();
    expect(await db.components.count()).toBe(0);
    expect(reload).not.toHaveBeenCalled();
  });

  it('restores on confirm, tells other tabs, reloads, and says so after the reload', async () => {
    const text = JSON.stringify(await takeSnapshot());
    const before = await dishNames();
    await db.components.clear();
    const otherTab = vi.fn();
    const stop = listenForRestore(otherTab);
    render(<BackupSection />);

    await choose(text);
    await userEvent.click(await screen.findByRole('button', { name: 'Replace everything' }));

    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(await dishNames()).toEqual(before);
    await waitFor(() => expect(otherTab).toHaveBeenCalledOnce());
    stop();

    cleanup();
    render(<BackupSection />);
    expect(screen.getByRole('status')).toHaveTextContent('Your backup was restored.');
    expect(screen.getByText(/^Last backup: /)).toBeInTheDocument();
    cleanup();
    render(<BackupSection />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('refuses a wrong file in plain words', async () => {
    const before = await dishNames();
    render(<BackupSection />);

    await choose('{"name":"something else"}');

    expect(await screen.findByRole('alert')).toHaveTextContent('This is not a Food Planner backup.');
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(await dishNames()).toEqual(before);
  });
});

describe('SettingsLink', () => {
  it('reminds only while a week is planned and no backup was made', async () => {
    render(<SettingsLink />);
    expect(await screen.findByRole('link', { name: 'Settings (no backup yet)' })).toHaveAttribute('href', '/settings');
    cleanup();

    localStorage.setItem('food-planner.last-backup', '2026-01-01T00:00:00.000Z');
    render(<SettingsLink />);
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
    cleanup();

    localStorage.clear();
    await db.saved_plans.clear();
    render(<SettingsLink />);
    expect(await screen.findByRole('link', { name: 'Settings' })).toBeInTheDocument();
  });
});
