/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { ComponentLibrary } from './ComponentLibrary';

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.app_state.put({ id: 'app', initialised: true });
});
afterEach(cleanup);

describe('the Library page with no parts and no dishes', () => {
  it('renders, and opens Manage Parts, without throwing', async () => {
    render(<ComponentLibrary />);

    await userEvent.click(await screen.findByRole('button', { name: 'Manage Parts' }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/something went wrong|error/i)).toBeNull());
  });
});
