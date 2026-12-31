/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/db/client'
import { openDatabase } from '@/db/open'
import { takeSnapshot } from '@/services/snapshot'
import { useSyncStatus } from '@/services/sync'
import { SYNC_ACCOUNT, type SyncAccount } from '@/services/sync-account'
import { AccountSection } from './AccountSection'

// happy-dom has neither locks nor a secure address.
Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (_name: string, work: () => unknown) => work() } })
Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })

const account: SyncAccount = { accountId: 'a', email: 'me@example.com', revision: 1, savedAt: '2026-12-31T10:00:00.000Z', fingerprint: 'x', sent: null, fromOtherAccount: false }
const fetched = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>()

beforeEach(async () => {
  localStorage.clear()
  useSyncStatus.setState({ status: { kind: 'off' } })
  await Promise.all(db.tables.map((t) => t.clear()))
  await openDatabase()
  fetched.mockReset()
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AccountSection', () => {
  it('says at sign-up that a password cannot be reset, and says why a sign-up failed', async () => {
    fetched.mockResolvedValue(Response.json({ code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' }, { status: 422 }))
    render(<AccountSection />)
    await userEvent.click(screen.getByRole('button', { name: 'Create an account' }))
    expect(screen.getByText('A forgotten password cannot be reset yet.')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Email'), 'me@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'long enough password')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('There is already an account with this email.')
    expect(SYNC_ACCOUNT.read()).toBeNull()
  })

  it('shows both copies when both changed, and writes nothing by itself', async () => {
    SYNC_ACCOUNT.write(account)
    const here = await takeSnapshot()
    const theirs = { ...here, tables: { ...here.tables, components: here.tables.components.slice(0, 3) } }
    useSyncStatus.setState({ status: { kind: 'choice', choice: {
      here: { snapshot: here, changedAt: '2026-12-30T10:00:00.000Z' },
      account: { revision: 2, savedAt: '2026-12-31T10:00:00.000Z', snapshot: theirs },
    } } })
    render(<AccountSection />)
    expect(within(screen.getByRole('region', { name: 'In this browser' })).getByText(/Last changed 30 Dec|Last changed Dec 30/)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'In your account' })).getByText(/^3 dishes, /)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Save it to a file' })).toHaveLength(2)
    expect(fetched).not.toHaveBeenCalled()
  })

  it('warns before signing out deletes changes the account does not have', async () => {
    SYNC_ACCOUNT.write(account)
    fetched.mockRejectedValue(new TypeError('Failed to fetch'))
    await db.categories.add({ name: 'Not saved' } as never)
    render(<AccountSection />)
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sign out and delete it here' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Some changes here are not in your account.')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Lose the changes and sign out' })).toBeEnabled())
    expect(await db.categories.count()).toBeGreaterThan(0)
    expect(SYNC_ACCOUNT.read()).not.toBeNull()
  })
})
