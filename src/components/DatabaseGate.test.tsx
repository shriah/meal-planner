/** @vitest-environment happy-dom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { databaseProblem } from '@/db/open';
import { DatabaseGate } from './DatabaseGate';

const nav = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));
const reportError = vi.hoisted(() => vi.fn());
vi.mock('@/lib/report-error', () => ({ reportError }));

const show = () => render(<DatabaseGate><p>The app</p></DatabaseGate>);
const failOpen = (name: string) => vi.spyOn(db, 'open').mockImplementation(() => Dexie.Promise.reject(new DOMException('no', name)));

beforeEach(async () => {
  nav.pathname = '/';
  reportError.mockClear();
  await db.delete();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('DatabaseGate', () => {
  it('shows the app once the database is open, with a library that waits for setup', async () => {
    show();
    expect(screen.queryByText('The app')).not.toBeInTheDocument();
    expect(await screen.findByText('The app', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(await db.components.count()).toBe(0);
    expect(await db.app_state.get('app')).toEqual({ id: 'app', initialised: true, setup: 'pending', cuisines: [] });
    expect(reportError).not.toHaveBeenCalled();
  });

  it.each([
    ['SecurityError', 'This browser is not letting the app store anything'],
    ['InvalidStateError', 'This browser is not letting the app store anything'],
    ['QuotaExceededError', 'There is no storage space left'],
    ['AbortError', 'Your planner could not be opened'],
  ])('says what is wrong when opening fails with %s, and reports it', async (name, title) => {
    failOpen(name);
    show();
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(screen.queryByText('The app')).not.toBeInTheDocument();
    expect(reportError).toHaveBeenCalledWith('database', expect.anything());
  });

  it('never tells the person to delete or clear anything', async () => {
    for (const name of ['SecurityError', 'QuotaExceededError', 'AbortError']) {
      failOpen(name);
      const { container } = show();
      await screen.findByRole('alert');
      expect(container.textContent).not.toMatch(/\b(delete|clear|remove|reset)\b/i);
      cleanup();
    }
  });

  it('asks for a reload, and lets go of the database, when another tab opens a newer version', async () => {
    show();
    await screen.findByText('The app', {}, { timeout: 5000 });
    const newer = new Dexie(db.name);
    newer.version(db.verno + 1).stores({ later: 'id' });
    await act(async () => { await newer.open(); });
    expect(await screen.findByRole('heading', { name: 'Food Planner has been updated' })).toBeInTheDocument();
    expect(screen.queryByText('The app')).not.toBeInTheDocument();
    await expect(db.components.count()).rejects.toThrow();
    newer.close();
  });

  it('does not run older code over a database a newer version has upgraded', async () => {
    const newer = new Dexie(db.name);
    newer.version(db.verno + 1).stores({ later: 'id' });
    await newer.open();
    newer.close();
    show();
    expect(await screen.findByRole('heading', { name: 'Food Planner has been updated' })).toBeInTheDocument();
    expect(reportError).not.toHaveBeenCalled();
  });

  it('says to close other tabs while one holds an old version, then carries on', async () => {
    const old = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open(db.name, 10);
      req.onsuccess = () => resolve(req.result);
    });
    show();
    expect(await screen.findByRole('heading', { name: 'Close the other Food Planner tabs' })).toBeInTheDocument();
    await act(async () => { old.close(); });
    expect(await screen.findByText('The app', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('shows a page that needs no database even when it cannot be opened', async () => {
    nav.pathname = '/privacy';
    failOpen('SecurityError');
    show();
    expect(screen.getByText('The app')).toBeInTheDocument();
  });
});

describe('databaseProblem', () => {
  it('finds the browser\'s error inside Dexie\'s', () => {
    expect(databaseProblem(new Dexie.OpenFailedError(new DOMException('full', 'QuotaExceededError')))).toBe('full');
    expect(databaseProblem(new Dexie.MissingAPIError('none'))).toBe('unavailable');
    expect(databaseProblem('odd')).toBe('unknown');
  });
});
