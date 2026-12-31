/** @vitest-environment happy-dom */

import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '@/db/client'
import { openDatabase } from '@/db/open'
import { useSyncStatus } from './sync'
import { SYNC_ACCOUNT } from './sync-account'
import { startSyncing } from './sync-runner'

// happy-dom has no locks.
Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (_name: string, work: () => unknown) => work() } })

const fetched = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>()
const saves = () => fetched.mock.calls.filter(([, init]) => init?.method === 'PUT').length
let stop = () => {}

beforeEach(async () => {
  localStorage.clear()
  await Promise.all(db.tables.map((t) => t.clear()))
  await openDatabase()
  let revision = 0
  let saveId: string | null = null
  fetched.mockReset().mockImplementation(async (_path, init) => {
    if (init?.method === 'PUT') {
      revision += 1
      saveId = (JSON.parse(String(init.body)) as { saveId: string }).saveId
    }
    return Response.json({ accountId: 'a', email: 'a@example.com', revision, saveId, savedAt: null })
  })
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => {
  stop()
  vi.unstubAllGlobals()
})

const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms) })

it('makes no request without an account, whatever happens', async () => {
  stop = startSyncing()
  await db.categories.add({ name: 'New' } as never)
  document.dispatchEvent(new Event('visibilitychange'))
  window.dispatchEvent(new Event('online'))
  await wait(3500)
  expect(fetched).not.toHaveBeenCalled()
}, 10_000)

it('saves a few changes in a row once they settle, as one save', async () => {
  SYNC_ACCOUNT.write({ accountId: 'a', email: 'a@example.com', revision: 0, savedAt: null, fingerprint: null, sent: null, fromOtherAccount: false })
  stop = startSyncing()
  await vi.waitFor(() => expect(useSyncStatus.getState().status.kind).toBe('saved'))
  expect(saves()).toBe(0)
  for (const name of ['One', 'Two', 'Three']) await db.categories.add({ name } as never)
  expect(saves()).toBe(0)
  await vi.waitFor(() => expect(saves()).toBe(1), { timeout: 5000 })
  await wait(200)
  expect(saves()).toBe(1)
}, 10_000)

it('tries again a few seconds after no answer', async () => {
  SYNC_ACCOUNT.write({ accountId: 'a', email: 'a@example.com', revision: 0, savedAt: null, fingerprint: null, sent: null, fromOtherAccount: false })
  fetched.mockImplementationOnce(async () => Response.json({}, { status: 503 }))
  stop = startSyncing()
  await vi.waitFor(() => expect(useSyncStatus.getState().status.kind).toBe('offline'))
  await vi.waitFor(() => expect(useSyncStatus.getState().status.kind).toBe('saved'), { timeout: 8000 })
  expect(fetched).toHaveBeenCalledTimes(2)
}, 10_000)
