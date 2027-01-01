/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/db/client'
import { seedIndianLibrary } from '@/test/indian-library'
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
  await seedIndianLibrary()
  fetched.mockReset()
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AccountSection', () => {
  it('creates an account with the email only, and can send the link again', async () => {
    fetched.mockImplementation(async () => Response.json({ status: true }))
    render(<AccountSection />)
    await userEvent.click(screen.getByRole('tab', { name: 'Create account' }))
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Email'), 'me@example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Send the link' }))
    expect(await screen.findByRole('status')).toHaveTextContent('We sent a link to me@example.com.')
    expect(SYNC_ACCOUNT.read()).toBeNull()

    fetched.mockImplementation(async () => Response.json({ code: 'EMAIL_NOT_SENT' }, { status: 503 }))
    await userEvent.click(screen.getByRole('button', { name: 'Send it again' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The email could not be sent. Try again in a few minutes.')
    expect(fetched.mock.calls.map(([path, init]) => [path, init?.body])).toEqual(Array(2).fill(['/api/auth/sign-up/email', '{"email":"me@example.com"}']))
  })

  it('keeps each action with its own fields, and the address between them', async () => {
    render(<AccountSection />)
    const buttons = () => screen.getAllByRole('button').map((b) => b.textContent)
    expect(screen.getByRole('tab', { name: 'Sign in' })).toHaveAttribute('aria-selected', 'true')
    expect(buttons()).toEqual(['Forgot password?', 'Sign in'])
    await userEvent.type(screen.getByLabelText('Email'), 'me@example.com')

    await userEvent.click(screen.getByRole('tab', { name: 'Create account' }))
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveValue('me@example.com')
    expect(buttons()).toEqual(['Send the link'])

    await userEvent.click(screen.getByRole('tab', { name: 'Sign in' }))
    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(buttons()).toEqual(['Send the link', 'Back to sign in'])
    await userEvent.click(screen.getByRole('button', { name: 'Back to sign in' }))
    expect(screen.getByLabelText('Email')).toHaveValue('me@example.com')
    expect(fetched).not.toHaveBeenCalled()
  })

  it('offers only signing in to somebody whose session ended', () => {
    SYNC_ACCOUNT.write(account)
    useSyncStatus.setState({ status: { kind: 'signed-out' } })
    render(<AccountSection />)
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveValue('me@example.com')
  })

  it('does not say whether a forgotten password had an account', async () => {
    fetched.mockImplementation(async () => Response.json({ status: true }))
    render(<AccountSection />)
    await userEvent.type(screen.getByLabelText('Email'), 'me@example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    await userEvent.click(screen.getByRole('button', { name: 'Send the link' }))
    expect(await screen.findByRole('status')).toHaveTextContent('If me@example.com has an account, a link to set a new password is on its way.')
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
