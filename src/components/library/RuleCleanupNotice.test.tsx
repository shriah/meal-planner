/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, RULE_CLEANUP_NOTICE_ID, type NoticeRecord } from '@/db/client';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import { LibraryLookupProvider, useLibraryLookup } from './LibraryLookup';
import { RuleCleanupNotice, cleanupSummary } from './RuleCleanupNotice';
import { ComponentLibrary } from './ComponentLibrary';

const notice = (over: Partial<NoticeRecord> = {}): NoticeRecord => ({
  id: RULE_CLEANUP_NOTICE_ID, kind: 'rule-cleanup', converted: 0, dropped: [], created_at: '', dismissed: false,
  changed: [
    { id: 4, name: 'No idli', reason: 'rewritten' },
    { id: 5, name: 'Dosa daily', reason: 'removed' },
    { id: 6, name: 'Needs sambar', reason: 'switched off' },
    { id: 7, name: 'Another', reason: 'rewritten' },
  ],
  ...over,
});

beforeEach(async () => {
  await db.notices.clear();
});
afterEach(() => cleanup());

describe('RuleCleanupNotice', () => {
  it('shows nothing when no delete left a notice, or it was dismissed', async () => {
    const { container, rerender } = render(<RuleCleanupNotice />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
    await db.notices.put(notice({ dismissed: true }));
    rerender(<RuleCleanupNotice />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it('says how many rules changed, were removed and were switched off', async () => {
    await db.notices.put(notice());
    render(<RuleCleanupNotice />);
    expect(await screen.findByText('2 rules changed, 1 removed, 1 switched off')).toBeInTheDocument();
  });

  it('leaves out the counts that are zero', () => {
    expect(cleanupSummary([{ id: 1, name: 'A', reason: 'removed' }])).toBe('1 rule removed');
    expect(cleanupSummary([{ id: 1, name: 'A', reason: 'switched off' }, { id: 2, name: 'B', reason: 'switched off' }])).toBe('2 rules switched off');
  });

  it('names the rules, linking those still there to the Rules page', async () => {
    await db.notices.put(notice());
    render(<RuleCleanupNotice />);
    expect(await screen.findByRole('link', { name: 'No idli' })).toHaveAttribute('href', '/rules#rule-4');
    expect(screen.getByRole('link', { name: 'Needs sambar' })).toHaveAttribute('href', '/rules#rule-6');
    expect(screen.getByText('Dosa daily')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Dosa daily' })).toBeNull();
  });

  it('does not link a rule the notice says was removed, even if an earlier entry changed it', async () => {
    await db.notices.put(notice({ changed: [{ id: 4, name: 'Later removed', reason: 'rewritten' }, { id: 4, name: 'Later removed', reason: 'removed' }] }));
    render(<RuleCleanupNotice />);
    await screen.findAllByText('Later removed');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('is dismissed through the notices table', async () => {
    await db.notices.put(notice());
    const { container } = render(<RuleCleanupNotice />);
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss rule cleanup notice' }));
    expect((await db.notices.get(RULE_CLEANUP_NOTICE_ID))?.dismissed).toBe(true);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('appears on the library page, before and after the library has loaded', async () => {
    await ensurePartsAndTagGroups();
    await db.notices.put(notice());
    function WhenLoaded({ children }: { children: React.ReactNode }) {
      return useLibraryLookup().loaded ? <>{children}</> : null;
    }
    render(<LibraryLookupProvider><ComponentLibrary /></LibraryLookupProvider>);
    expect(await screen.findByText('2 rules changed, 1 removed, 1 switched off')).toBeInTheDocument();
    cleanup();
    render(<LibraryLookupProvider><WhenLoaded><ComponentLibrary /></WhenLoaded></LibraryLookupProvider>);
    expect(await screen.findByText('2 rules changed, 1 removed, 1 switched off')).toBeInTheDocument();
  });
});
