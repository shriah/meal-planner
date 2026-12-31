import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { emailsTo, forgetAttempts, linkIn, PASSWORD, startServer, TestBrowser } from '@/test/accounts-server'
import { serverDb } from './db/client'
import { session, user } from './db/schema'

// Checking a password takes a fifth of a second. These replace the password in that time.
const race = vi.hoisted(() => ({ whileChecking: null as (() => Promise<unknown>) | null }))
vi.mock('./password', async (importOriginal) => {
  const real = await importOriginal<typeof import('./password')>()
  return {
    ...real,
    verifyPassword: async (check: { hash: string; password: string }) => {
      const isRight = await real.verifyPassword(check)
      const { whileChecking } = race
      race.whileChecking = null
      await whileChecking?.()
      return isRight
    },
  }
})
vi.setConfig({ testTimeout: 30_000 })

const NEW = 'a different long one'
const THIEFS = 'the thief wants this one'
let people = 0
const tokenFor = (email: string) => linkIn(emailsTo(email).at(-1)!).token
const change = (browser: TestBrowser, currentPassword: string, newPassword: string) =>
  browser.send('POST', '/api/auth/change-password', { currentPassword, newPassword, revokeOtherSessions: true })
const canSync = async (browser: TestBrowser) => (await browser.fetch('/api/sync')).status === 200
const sessionsOf = (email: string) => serverDb().select({ id: session.id }).from(session).innerJoin(user, eq(user.id, session.userId)).where(eq(user.email, email))

/** An account whose password a thief knows, and a link its owner has asked for. */
async function stolen() {
  const email = `raced${++people}@example.com`
  const [owner, thief] = [new TestBrowser(), new TestBrowser()]
  expect((await owner.signUp(email)).status).toBe(200)
  await owner.askToReset(email)
  return { email, owner, thief, token: tokenFor(email) }
}

let stop: () => Promise<void>
beforeAll(async () => { stop = await startServer() })
afterAll(() => stop())
beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await forgetAttempts()
})
afterEach(() => {
  race.whileChecking = null
  vi.restoreAllMocks()
})

it('a sign-in with the old password gets no session when a reset comes while it is checked', async () => {
  const { email, owner, thief, token } = await stolen()
  race.whileChecking = async () => expect((await owner.setPassword(token, NEW)).status).toBe(200)
  const answer = await thief.signIn(email, PASSWORD)
  expect([answer.status, await answer.json()]).toMatchObject([401, { code: 'INVALID_EMAIL_OR_PASSWORD' }])
  expect(await canSync(thief)).toBe(false)
  expect(await sessionsOf(email)).toEqual([])
  expect((await owner.signIn(email, NEW)).status).toBe(200)
})

it('nor when a password change does, which leaves the browser that made it signed in', async () => {
  const { email, owner, thief } = await stolen()
  // The change checks a password too, by then without a race.
  race.whileChecking = async () => expect((await change(owner, PASSWORD, NEW)).status).toBe(200)
  expect((await thief.signIn(email, PASSWORD)).status).toBe(401)
  expect(await canSync(thief)).toBe(false)
  expect(await canSync(owner)).toBe(true)
  expect(await sessionsOf(email)).toHaveLength(1)
})

it('a password change begun with the old password does not undo a reset', async () => {
  const { email, owner, thief, token } = await stolen()
  await thief.signIn(email, PASSWORD)
  race.whileChecking = async () => expect((await owner.setPassword(token, NEW)).status).toBe(200)
  expect((await change(thief, PASSWORD, THIEFS)).status).toBe(400)
  expect(await canSync(thief)).toBe(false)
  expect((await thief.signIn(email, THIEFS)).status).toBe(401)
  expect((await owner.signIn(email, NEW)).status).toBe(200)
})

it('changing the password ends the links sent before', async () => {
  const { email, owner, thief, token } = await stolen()
  expect((await change(owner, PASSWORD, NEW)).status).toBe(200)
  const refused = await thief.setPassword(token, THIEFS)
  expect([refused.status, await refused.json()]).toMatchObject([400, { code: 'INVALID_TOKEN' }])
  expect(await canSync(owner)).toBe(true)
  expect((await owner.signIn(email, NEW)).status).toBe(200)
})
