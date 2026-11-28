/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, RULE_MIGRATION_NOTICE_ID, RULE_MIGRATION_NOTICE_V27_ID, type NoticeRecord } from '@/db/client';
import { RuleMigrationNotice } from './RuleMigrationNotice';

const notice = (id: string, dropped: NoticeRecord['dropped'], converted = 3): NoticeRecord =>
  ({ id, kind: 'rule-migration', converted, dropped, created_at: '', dismissed: false });

// As v14 and v27 write them.
const V14 = notice(RULE_MIGRATION_NOTICE_ID, [{ id: 1, name: 'Ancient shape', reason: 'it could not be read' }]);
const V27 = notice(RULE_MIGRATION_NOTICE_V27_ID, [
  { id: 7, name: 'Spicy', reason: '"spicy" is not one of the old dietary values; the rule was left as it was' },
  { id: 8, name: 'Coastal', reason: 'the regional tag group no longer exists, so "coastal-konkan" cannot be matched; the rule was left as it was' },
]);

beforeEach(async () => {
  await db.notices.clear();
});
afterEach(() => cleanup());

describe('RuleMigrationNotice', () => {
  it('shows nothing when no upgrade left a notice', async () => {
    const { container } = render(<RuleMigrationNotice />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it('lists the old rules v14 removed, as before', async () => {
    await db.notices.put(V14);
    render(<RuleMigrationNotice />);

    expect(await screen.findByText('Rules were upgraded to the new planner')).toBeInTheDocument();
    expect(screen.getByText(/could not be converted faithfully and were removed/)).toBeInTheDocument();
    expect(screen.getByText('Ancient shape')).toBeInTheDocument();
  });

  it('lists the rules v27 left on the old tag fields, and says they match nothing and are not planned', async () => {
    await db.notices.put(V27);
    render(<RuleMigrationNotice />);

    expect(await screen.findByText('Some rules still match on old dish fields')).toBeInTheDocument();
    expect(screen.getByText(/Dishes no longer have these fields, so these rules match nothing and are not planned/)).toBeInTheDocument();
    expect(screen.getByText('Spicy')).toBeInTheDocument();
    expect(screen.getByText('Coastal')).toBeInTheDocument();
    expect(screen.getByText(/"spicy" is not one of the old dietary values/)).toBeInTheDocument();
    // Nothing was removed: the rules are still there to edit.
    expect(screen.queryByText(/were removed/)).not.toBeInTheDocument();
  });

  it('dismisses each notice on its own', async () => {
    await db.notices.bulkPut([V14, V27]);
    render(<RuleMigrationNotice />);

    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss old dish fields notice' }));
    await waitFor(() => expect(screen.queryByText('Some rules still match on old dish fields')).not.toBeInTheDocument());
    expect(screen.getByText('Rules were upgraded to the new planner')).toBeInTheDocument();
    expect((await db.notices.get(RULE_MIGRATION_NOTICE_V27_ID))?.dismissed).toBe(true);
    expect((await db.notices.get(RULE_MIGRATION_NOTICE_ID))?.dismissed).toBe(false);

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss rule upgrade notice' }));
    await waitFor(() => expect(screen.queryByText('Rules were upgraded to the new planner')).not.toBeInTheDocument());
  });

  it('shows a dismissed notice no more', async () => {
    await db.notices.bulkPut([{ ...V14, dismissed: true }, { ...V27, dismissed: true }]);
    const { container } = render(<RuleMigrationNotice />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});
