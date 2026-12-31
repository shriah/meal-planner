import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FORMAT, FORMAT_VERSION, type Snapshot } from '@/services/snapshot-format'
import { MAX_SYNC_BYTES } from '@/services/sync-protocol'
import { forgetAttempts, PASSWORD, startServer, TestBrowser } from '@/test/accounts-server'
import { serverDb } from './db/client'
import { account, plannerSnapshot, rateLimit, session, user } from './db/schema'
import { SIGN_INS_PER_ACCOUNT } from './sign-in-limit'

// Passwords are hashed for real, which is slow on purpose: ten tries take seconds on a busy machine.
vi.setConfig({ testTimeout: 30_000 })

const snapshot = (dish: string): Snapshot => ({
  format: FORMAT, formatVersion: FORMAT_VERSION, databaseVersion: 30, createdAt: '2026-12-31T10:00:00.000Z',
  tables: { components: [{ id: 1, name: dish }] },
})

let emails = 0
async function signedUp() {
  const browser = new TestBrowser()
  const email = `person${++emails}@example.com`
  expect((await browser.signUp(email)).status).toBe(200)
  const { accountId } = await (await browser.fetch('/api/sync')).json() as { accountId: string }
  const save = (baseRevision: number, dish: string, over: object = {}) =>
    browser.send('PUT', '/api/sync/snapshot', { accountId, baseRevision, saveId: randomUUID(), snapshot: snapshot(dish), ...over })
  const dish = async () => {
    const { snapshot: held } = await (await browser.fetch('/api/sync/snapshot')).json() as { snapshot: Snapshot | null }
    return held?.tables.components[0].name
  }
  return { browser, email, accountId, save, dish }
}

let stop: () => Promise<void>
let logged: ReturnType<typeof vi.spyOn>
beforeAll(async () => { stop = await startServer() })
afterAll(() => stop())
beforeEach(async () => {
  logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  await forgetAttempts()
})
afterEach(() => { vi.restoreAllMocks() })

describe('signing in', () => {
  it('signs up, out and in again, and stores nothing about where from', async () => {
    const { browser, email } = await signedUp()
    await browser.send('POST', '/api/auth/sign-out', {})
    expect((await browser.fetch('/api/sync')).status).toBe(401)
    expect((await browser.signIn(email, 'not the password')).status).toBe(401)
    expect((await browser.signIn(email)).status).toBe(200)
    expect(await (await browser.fetch('/api/sync')).json()).toMatchObject({ email, revision: 0, savedAt: null })
    expect((await serverDb().select().from(session)).every((s) => !s.ipAddress && !s.userAgent)).toBe(true)
    expect((await serverDb().select().from(account)).every((a) => a.password && !a.password.includes(PASSWORD))).toBe(true)
  })

  it('refuses a short password and an email already used', async () => {
    const { email } = await signedUp()
    expect((await new TestBrowser().signUp('short@example.com', 'short')).status).toBe(400)
    expect((await new TestBrowser().signUp(email)).status).toBe(422)
  })

  it('limits guesses at a password, whatever address the caller claims', async () => {
    const { email } = await signedUp()
    const browser = new TestBrowser()
    for (let i = 0; i < 10; i++) expect((await browser.signIn(email, `guess ${i} guess`)).status).toBe(401)
    expect((await browser.signIn(email)).status).toBe(429)
    const claimed = await browser.send('POST', '/api/auth/sign-in/email', { email, password: PASSWORD }, { 'x-food-planner-client': '198.51.100.7' })
    expect(claimed.status).toBe(429)
  })

  it('limits guesses at one account made from many addresses, but not for a browser that signed in to it before', async () => {
    const { browser, email } = await signedUp()
    await browser.send('POST', '/api/auth/sign-out', {})
    // Two spellings of the email, and each guess from an address of its own.
    const guesses = Array.from({ length: SIGN_INS_PER_ACCOUNT + 5 }, (_, i) => new TestBrowser().signIn(i % 2 ? email : email.toUpperCase(), 'a wrong guess'))
    const statuses = (await Promise.all(guesses)).map((response) => response.status)
    expect(statuses.filter((status) => status === 401)).toHaveLength(SIGN_INS_PER_ACCOUNT)
    expect(statuses.filter((status) => status === 429)).toHaveLength(5)
    expect((await new TestBrowser().signIn(email)).status).toBe(429)

    expect((await browser.signIn(email)).status).toBe(200)
    // Having signed in to one account says nothing about another.
    const { browser: neighbour } = await signedUp()
    expect((await neighbour.signIn(email)).status).toBe(429)
    expect(JSON.stringify(await serverDb().select().from(rateLimit))).not.toContain(email)

    vi.useFakeTimers({ now: Date.now() + 61 * 60 * 1000, toFake: ['Date'] })
    try {
      expect((await new TestBrowser().signIn(email)).status).toBe(200)
    } finally {
      vi.useRealTimers()
    }
  }, 60_000)

  it('counts one endpoint once, however its path is written', async () => {
    const { email } = await signedUp()
    const browser = new TestBrowser()
    for (let i = 0; i < 10; i++) await browser.signIn(email, 'a wrong guess')
    expect((await browser.send('POST', '/api/auth/s%69gn-in%2Femail', { email, password: PASSWORD })).status).toBe(429)
    expect((await serverDb().select().from(rateLimit)).filter(({ key }) => key.includes('%'))).toEqual([])
  })

  it('writes nothing a caller sent to the log', async () => {
    const { email } = await signedUp()
    await new TestBrowser().send('POST', '/api/auth/sign-in/email', { email, password: PASSWORD, callbackURL: `https://evil.example/\nAccounts: ${email} was let in` })
    expect(logged).toHaveBeenCalled()
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/evil|was let in|@/)
  })

  it('refuses another site, and the parts of Better Auth the app does not use', async () => {
    const { browser, email, save, dish } = await signedUp()
    await save(0, 'Idli')
    const elsewhere = { origin: 'https://evil.example' }
    expect((await new TestBrowser().send('POST', '/api/auth/sign-in/email', { email, password: PASSWORD }, elsewhere)).status).toBe(403)
    expect((await browser.send('POST', '/api/auth/delete-user', { password: PASSWORD }, elsewhere)).status).toBe(403)
    expect((await browser.send('PUT', '/api/sync/snapshot', {}, elsewhere)).status).toBe(403)
    expect((await browser.send('POST', '/api/auth/request-password-reset', { email })).status).toBe(404)
    expect((await browser.send('POST', '/api/auth/update-user', { name: 'x' })).status).toBe(404)
    expect(await dish()).toBe('Idli')
  })

  it('changing the password ends the other sessions', async () => {
    const { browser, email } = await signedUp()
    const other = new TestBrowser()
    await other.signIn(email)
    const change = (currentPassword: string) => browser.send('POST', '/api/auth/change-password', { currentPassword, newPassword: 'another long one', revokeOtherSessions: true })
    expect((await change('wrong password')).status).toBe(400)
    expect((await other.fetch('/api/sync')).status).toBe(200)
    expect((await change(PASSWORD)).status).toBe(200)
    expect((await other.fetch('/api/sync')).status).toBe(401)
    expect((await browser.fetch('/api/sync')).status).toBe(200)
    expect((await other.signIn(email)).status).toBe(401)
    expect((await other.signIn(email, 'another long one')).status).toBe(200)
  })

  it('renews the cookie of a session in use', async () => {
    const { browser } = await signedUp()
    expect((await browser.fetch('/api/sync')).headers.getSetCookie()).toEqual([])
    vi.useFakeTimers({ now: Date.now() + 3 * 24 * 60 * 60 * 1000, toFake: ['Date'] })
    try {
      expect((await browser.fetch('/api/sync')).headers.getSetCookie().join()).toMatch(/session_token=.+Max-Age=5184000.+HttpOnly; SameSite=Lax/)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the stored copy', () => {
  it('belongs to one account: another can neither read nor write it', async () => {
    const a = await signedUp()
    const b = await signedUp()
    await a.save(0, 'Idli')
    expect(await b.dish()).toBeUndefined()
    expect((await b.save(0, 'Dosa', { accountId: a.accountId })).status).toBe(403)
    expect((await b.save(1, 'Dosa')).status).toBe(409)
    expect((await b.save(0, 'Dosa')).status).toBe(200)
    expect([await a.dish(), await b.dish()]).toEqual(['Idli', 'Dosa'])
  })

  it('is out of reach without a session', async () => {
    const { save } = await signedUp()
    await save(0, 'Idli')
    const stranger = new TestBrowser()
    for (const [method, path] of [['GET', '/api/sync'], ['GET', '/api/sync/snapshot'], ['PUT', '/api/sync/snapshot']]) {
      expect((await stranger.send(method, path, method === 'GET' ? undefined : {})).status).toBe(401)
    }
  })

  it('refuses a save made from an older revision and says what is held', async () => {
    const { save, dish } = await signedUp()
    expect(await (await save(0, 'Idli')).json()).toMatchObject({ revision: 1 })
    expect(await (await save(1, 'Dosa')).json()).toMatchObject({ revision: 2 })
    const refused = await save(1, 'Poha')
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ revision: 2 })
    expect((await save(0, 'Poha')).status).toBe(409)
    expect((await save(7, 'Poha')).status).toBe(409)
    expect(await dish()).toBe('Dosa')
  })

  it('keeps one of several saves made at the same moment', async () => {
    const { save } = await signedUp()
    for (const base of [0, 1]) {
      const statuses = (await Promise.all(['a', 'b', 'c'].map((dish) => save(base, dish)))).map((r) => r.status)
      expect(statuses.toSorted()).toEqual([200, 409, 409])
    }
  })

  it('refuses what is not a planner, or is too big', async () => {
    const { browser, save, dish } = await signedUp()
    await save(0, 'Idli')
    expect((await save(1, '', { snapshot: { hello: 'there' } })).status).toBe(400)
    expect((await save(1, '', { snapshot: { ...snapshot('x'), tables: { components: [{ id: 'one', name: 5 }] } } })).status).toBe(400)
    expect((await save(1, 'x'.repeat(MAX_SYNC_BYTES))).status).toBe(413)
    expect((await browser.send('PUT', '/api/sync/snapshot', {}, { 'content-type': 'text/plain' })).status).toBe(415)
    expect(await dish()).toBe('Idli')
  })
})

describe('deleting the account', () => {
  it('needs the password and leaves nothing behind', async () => {
    const { browser, email, accountId, save } = await signedUp()
    const other = new TestBrowser()
    await other.signIn(email)
    await save(0, 'Idli')
    expect((await browser.send('POST', '/api/auth/delete-user', {})).status).toBe(400)
    expect((await browser.send('POST', '/api/auth/delete-user', { password: 'wrong password' })).status).toBe(400)
    expect((await browser.send('POST', '/api/auth/delete-user', { password: PASSWORD })).status).toBe(200)

    for (const table of [session, account, plannerSnapshot]) {
      expect((await serverDb().select().from(table)).filter((row) => row.userId === accountId)).toEqual([])
    }
    expect((await serverDb().select().from(user)).map((u) => u.email)).not.toContain(email)
    expect((await other.fetch('/api/sync')).status).toBe(401)
    expect((await other.signIn(email)).status).toBe(401)
  })
})

it('logs a failure without the values it was about', async () => {
  const { save, email } = await signedUp()
  await serverDb().execute('alter table planner_snapshot rename to away')
  try {
    expect((await save(0, 'Secret dish')).status).toBe(500)
  } finally {
    await serverDb().execute('alter table away rename to planner_snapshot')
  }
  const text = JSON.stringify(logged.mock.calls)
  expect(text).toContain('Saving a planner failed')
  expect(text).not.toContain('Secret dish')
  expect(text).not.toContain(email)
})
