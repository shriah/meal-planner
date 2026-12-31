/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '@/db/client'
import { openDatabase } from '@/db/open'
import { linkFragment } from '@/services/account-rules'
import { useSyncStatus } from '@/services/sync'
import { SYNC_ACCOUNT } from '@/services/sync-account'
import { SetPassword } from './SetPassword'

// happy-dom has no locks.
Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (_name: string, work: () => unknown) => work() } })

const fetched = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>()
const copy = { accountId: 'a', email: 'me@example.com', revision: 0, savedAt: null, saveId: null }
const open = (isNew: boolean) => {
  window.location.hash = linkFragment({ token: 'the-token', email: 'me@example.com', isNew })
  render(<SetPassword />)
}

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
  window.location.hash = ''
})

it('changes nothing when opened, and sets the password, signs in and syncs when the button is pressed', async () => {
  fetched.mockImplementation(async (path) => Response.json(path === '/api/sync' ? copy : { status: true }))
  open(true)
  expect(screen.getByText('me@example.com')).toBeInTheDocument()
  expect(fetched).not.toHaveBeenCalled()

  await userEvent.type(screen.getByLabelText('Password'), 'long enough password')
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
  expect(await screen.findByRole('heading', { name: 'Your account is ready' })).toBeInTheDocument()
  expect(await screen.findByText(/This browser is signed in as/)).toBeInTheDocument()
  expect(fetched.mock.calls.slice(0, 2).map(([path, init]) => [path, init?.body])).toEqual([
    ['/api/auth/reset-password', '{"token":"the-token","newPassword":"long enough password"}'],
    ['/api/auth/sign-in/email', '{"email":"me@example.com","password":"long enough password"}'],
  ])
  expect(window.location.hash).toBe('#created')
  expect(SYNC_ACCOUNT.read()).toMatchObject({ accountId: 'a' })
})

it('offers a new link when this one is used or too old', async () => {
  fetched.mockImplementation(async () => Response.json({ code: 'INVALID_TOKEN' }, { status: 400 }))
  open(false)
  await userEvent.type(screen.getByLabelText('New password'), 'long enough password')
  await userEvent.click(screen.getByRole('button', { name: 'Set password' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('This link no longer works.')
  await userEvent.click(screen.getByRole('button', { name: 'Get a new link' }))
  expect(screen.getByLabelText('Email')).toHaveValue('me@example.com')
  expect(screen.getByRole('button', { name: 'Send the link' })).toBeInTheDocument()
})

it('asks to sign in when the password was set but signing in failed', async () => {
  fetched.mockImplementation(async (path) => {
    if (path === '/api/auth/reset-password') return Response.json({ status: true })
    throw new TypeError('Failed to fetch')
  })
  open(false)
  await userEvent.type(screen.getByLabelText('New password'), 'long enough password')
  await userEvent.click(screen.getByRole('button', { name: 'Set password' }))
  expect(await screen.findByRole('heading', { name: 'Your new password is set' })).toBeInTheDocument()
  expect(screen.getByRole('form', { name: 'Sign in' })).toBeInTheDocument()
})
