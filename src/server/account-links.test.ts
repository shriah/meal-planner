import { eq, like } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { LINK_MINUTES } from '@/services/account-rules'
import { emailsTo, forgetAttempts, keepEmail, linkIn, outbox, PASSWORD, startServer, TestBrowser } from '@/test/accounts-server'
import { auth } from './auth'
import { serverDb } from './db/client'
import { account, emailCount, rateLimit, session, user, verification } from './db/schema'
import { EmailRefused, setSendEmail } from './email'
import { SIGN_INS_PER_ACCOUNT } from './sign-in-limit'
import { answerTimes } from './even-time'

// As in `accounts.test.ts`: passwords are hashed for real.
vi.setConfig({ testTimeout: 30_000 })

let addresses = 0
const newAddress = () => `link${++addresses}@example.com`
const lastTo = (email: string) => emailsTo(email).at(-1)!
const tokenFor = (email: string) => linkIn(lastTo(email)).token
const ATTACKERS = 'the attackers password'

/** Everything about an answer that somebody could compare. */
async function seen(response: Response) {
  return { status: response.status, body: await response.text(), headers: [...response.headers.keys()].toSorted() }
}

let stop: () => Promise<void>
let logged: ReturnType<typeof vi.spyOn>[]
beforeAll(async () => { stop = await startServer() })
afterAll(() => stop())
beforeEach(async () => {
  logged = (['error', 'warn', 'info', 'log'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}))
  outbox.length = 0
  await forgetAttempts()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  setSendEmail(keepEmail)
  answerTimes.stepMs = 0
})

describe('signing up', () => {
  it('works once the link is used, in whichever browser it is opened', async () => {
    const email = newAddress()
    const [laptop, phone] = [new TestBrowser(), new TestBrowser()]
    expect((await laptop.askToSignUp(email)).status).toBe(200)
    expect(laptop.cookies.size).toBe(0)
    expect((await laptop.signIn(email)).status).toBe(401)

    expect(lastTo(email).subject).toBe('Finish creating your Food Planner account')
    expect(linkIn(lastTo(email))).toMatchObject({ email, isNew: true })
    expect((await phone.setPassword(tokenFor(email))).status).toBe(200)
    expect((await phone.signIn(email)).status).toBe(200)
    expect((await laptop.signIn(email)).status).toBe(200)
  })

  it('answers the same for a new, a waiting and a confirmed address, and sends each one email', async () => {
    const [fresh, waiting, confirmed] = [newAddress(), newAddress(), newAddress()]
    await new TestBrowser().askToSignUp(waiting)
    await new TestBrowser().signUp(confirmed)
    outbox.length = 0
    const answers = []
    for (const email of [fresh, waiting, confirmed]) answers.push(await seen(await new TestBrowser().askToSignUp(email)))
    expect(answers[0].status).toBe(200)
    expect(answers[1]).toEqual(answers[0])
    expect(answers[2]).toEqual(answers[0])
    expect(outbox.map((e) => [e.to, e.subject])).toEqual([
      [fresh, 'Finish creating your Food Planner account'],
      [waiting, 'Finish creating your Food Planner account'],
      [confirmed, 'You already have a Food Planner account'],
    ])
    // The holder's password is as it was.
    expect((await new TestBrowser().signIn(confirmed)).status).toBe(200)
  })

  it('answers the same when two sign-ups come at the same moment', async () => {
    const [fresh, confirmed] = [newAddress(), newAddress()]
    await new TestBrowser().signUp(confirmed)
    const both = async (email: string) => Promise.all([1, 2].map(async () => seen(await new TestBrowser().askToSignUp(email))))
    expect(await both(fresh)).toEqual(await both(confirmed))
  })
})

describe('somebody signs up with an address that is not theirs', () => {
  const attack = async (email: string) => {
    const attacker = new TestBrowser()
    // The page does not send a password; an attacker's own request may.
    await attacker.send('POST', '/api/auth/sign-up/email', { name: 'Click evil.example', email, password: ATTACKERS, callbackURL: 'https://evil.example', image: 'https://evil.example/x.png' })
    return attacker
  }
  const isShutOut = async (attacker: TestBrowser, email: string) => {
    expect(attacker.cookies.size).toBe(0)
    expect((await attacker.signIn(email, ATTACKERS)).status).toBe(401)
    expect((await attacker.fetch('/api/sync')).status).toBe(401)
  }

  it('the owner uses the link that the attacker caused', async () => {
    const email = newAddress()
    const attacker = await attack(email)
    await isShutOut(attacker, email)
    const owner = new TestBrowser()
    await owner.setPassword(tokenFor(email), PASSWORD)
    expect((await owner.signIn(email)).status).toBe(200)
    await isShutOut(attacker, email)
  })

  it('the owner signs up later, and the attacker again before the owner confirms', async () => {
    const email = newAddress()
    const attacker = await attack(email)
    const owner = new TestBrowser()
    await owner.askToSignUp(email)
    const ownersLink = tokenFor(email)
    await attack(email)
    await owner.setPassword(ownersLink, PASSWORD)
    expect((await owner.signIn(email)).status).toBe(200)
    await isShutOut(attacker, email)
    // And once more, now that the account works.
    await attack(email)
    await isShutOut(attacker, email)
    expect((await owner.signIn(email)).status).toBe(200)
  })

  it('puts nothing the attacker wrote into the email or the account', async () => {
    const email = newAddress()
    await attack(email)
    expect(JSON.stringify(lastTo(email))).not.toMatch(/evil/)
    const [row] = await serverDb().select().from(user).where(eq(user.email, email))
    expect(row).toMatchObject({ name: '', image: null, emailVerified: false })
  })
})

describe('a forgotten password', () => {
  it('is replaced through the link, which ends every session', async () => {
    const email = newAddress()
    const [phone, laptop] = [new TestBrowser(), new TestBrowser()]
    await phone.signUp(email)
    await laptop.signIn(email)
    expect((await laptop.askToReset(email)).status).toBe(200)
    expect(lastTo(email).subject).toBe('Set a new Food Planner password')
    expect((await phone.fetch('/api/sync')).status).toBe(200)

    expect((await laptop.setPassword(tokenFor(email), 'a different long one')).status).toBe(200)
    expect((await phone.fetch('/api/sync')).status).toBe(401)
    expect((await laptop.fetch('/api/sync')).status).toBe(401)
    expect((await phone.signIn(email)).status).toBe(401)
    expect((await phone.signIn(email, 'a different long one')).status).toBe(200)
  })

  it('answers the same with and without an account, and before the email is sent', async () => {
    const [known, unknown] = [newAddress(), newAddress()]
    await new TestBrowser().signUp(known)
    outbox.length = 0
    setSendEmail(() => new Promise(() => {}))
    const answers = [await seen(await new TestBrowser().askToReset(known)), await seen(await new TestBrowser().askToReset(unknown))]
    expect(answers[0].status).toBe(200)
    expect(answers[1]).toEqual(answers[0])
    setSendEmail(keepEmail)
    await new TestBrowser().askToReset(unknown)
    expect(outbox).toEqual([])
  })

  it('for a sign-up not confirmed yet, sends the link that confirms it', async () => {
    const email = newAddress()
    await new TestBrowser().askToSignUp(email)
    await new TestBrowser().askToReset(email)
    expect(lastTo(email).subject).toBe('Finish creating your Food Planner account')
  })
})

describe('a password that is easy to guess', () => {
  const EASY = { code: 'PASSWORD_EASY_TO_GUESS' }

  it('is refused when an account is created, reset or changed, and does not use up the link', async () => {
    const email = `somebody.long${++addresses}@example.com`
    const browser = new TestBrowser()
    for (const [ask, now] of [[browser.askToSignUp, PASSWORD], [browser.askToReset, 'a different long one']] as const) {
      await ask(email)
      const token = tokenFor(email)
      for (const password of ['1234567890', email, email.split('@')[0]]) {
        const refused = await browser.setPassword(token, password)
        expect([refused.status, await refused.json()]).toMatchObject([400, EASY])
      }
      expect((await browser.setPassword(token, now)).status).toBe(200)
      await forgetAttempts()
    }
    await browser.signIn(email, 'a different long one')
    const changed = await browser.send('POST', '/api/auth/change-password', { currentPassword: 'a different long one', newPassword: email, revokeOtherSessions: true })
    expect([changed.status, await changed.json()]).toMatchObject([400, EASY])
  })

  it('is not mentioned to who has no link or session, and asking for a link says nothing about it', async () => {
    const known = newAddress()
    await new TestBrowser().signUp(known)
    const stranger = new TestBrowser()
    expect(await (await stranger.setPassword('made-up', '1234567890')).json()).toMatchObject({ code: 'INVALID_TOKEN' })
    expect((await stranger.send('POST', '/api/auth/change-password', { currentPassword: 'x', newPassword: '1234567890' })).status).toBe(401)
    const answers = []
    for (const email of [known, newAddress()]) answers.push(await seen(await new TestBrowser().send('POST', '/api/auth/sign-up/email', { email, password: '1234567890' })))
    expect(answers[0].status).toBe(200)
    expect(answers[1]).toEqual(answers[0])
  })
})

it('lets the owner in with the new password while strangers use up the tries at the account', async () => {
  const email = newAddress()
  await new TestBrowser().signUp(email)
  await new TestBrowser().signIn(email, 'a wrong guess')
  await serverDb().update(rateLimit).set({ count: SIGN_INS_PER_ACCOUNT + 1 }).where(like(rateLimit.key, 'other|%'))
  const owner = new TestBrowser()
  expect((await owner.signIn(email)).status).toBe(429)
  await owner.askToReset(email)
  await owner.setPassword(tokenFor(email), 'a different long one')
  expect((await owner.signIn(email, 'a different long one')).status).toBe(200)
  expect((await new TestBrowser().signIn(email, 'a different long one')).status).toBe(429)
  const [{ password }] = await serverDb().select({ password: account.password }).from(account).innerJoin(user, eq(user.id, account.userId)).where(eq(user.email, email))
  expect(password).toMatch(/^scrypt\$65536\$8\$2\$/)
})

describe('a link', () => {
  it('works once, and takes the older ones with it', async () => {
    const email = newAddress()
    const browser = new TestBrowser()
    await browser.askToSignUp(email)
    const older = tokenFor(email)
    await browser.askToSignUp(email)
    const newer = tokenFor(email)
    // Two at the same moment: one wins.
    const statuses = (await Promise.all([browser.setPassword(newer), browser.setPassword(newer)])).map((r) => r.status)
    expect(statuses.toSorted()).toEqual([200, 400])
    for (const token of [newer, older, 'made-up']) {
      const refused = await browser.setPassword(token, ATTACKERS)
      expect(refused.status).toBe(400)
      expect(await refused.json()).toMatchObject({ code: 'INVALID_TOKEN' })
    }
  })

  it('stops working after an hour', async () => {
    const email = newAddress()
    const browser = new TestBrowser()
    await browser.askToSignUp(email)
    const token = tokenFor(email)
    vi.useFakeTimers({ now: Date.now() + (LINK_MINUTES + 1) * 60 * 1000, toFake: ['Date'] })
    expect((await browser.setPassword(token)).status).toBe(400)
  })

  it('is not used up by a password that is too short', async () => {
    const email = newAddress()
    const browser = new TestBrowser()
    await browser.askToSignUp(email)
    expect((await browser.setPassword(tokenFor(email), 'short')).status).toBe(400)
    expect((await browser.setPassword(tokenFor(email))).status).toBe(200)
  })

  it('is stored only as a hash, and written to no log', async () => {
    const email = newAddress()
    const browser = new TestBrowser()
    await browser.askToSignUp(email)
    const token = tokenFor(email)
    expect(JSON.stringify(await serverDb().select().from(verification))).not.toContain(token)
    await browser.setPassword(token)
    await browser.setPassword(token)
    const text = JSON.stringify(logged.map((spy) => spy.mock.calls))
    expect(text).not.toContain(token)
    expect(text).not.toContain(email)
  })

  it('starts with the address in the settings, whatever the request says its host is', async () => {
    const email = newAddress()
    await new TestBrowser().signUp(email)
    // Better Auth read its settings when it was first used; the links read them each time.
    void auth()
    vi.stubEnv('BETTER_AUTH_URL', 'https://planner.example.com')
    const asked = await new TestBrowser().send('POST', '/api/auth/request-password-reset', { email, redirectTo: 'http://localhost/evil' },
      { origin: 'https://planner.example.com', host: 'evil.example', 'x-forwarded-host': 'evil.example' })
    expect(asked.status).toBe(200)
    expect(lastTo(email).text).toMatch(/^https:\/\/planner\.example\.com\/set-password#token=/m)
    expect(JSON.stringify(lastTo(email))).not.toContain('evil')
  })

  it('is refused to another site', async () => {
    for (const path of ['sign-up/email', 'request-password-reset', 'reset-password']) {
      expect((await new TestBrowser().send('POST', `/api/auth/${path}`, { email: newAddress() }, { origin: 'https://evil.example' })).status).toBe(403)
    }
    expect(outbox).toEqual([])
  })
})

describe('limits', () => {
  const codeOf = async (response: Response) => ({ status: response.status, ...await response.json() as object })

  it('stops flooding one person from many places, the same with and without an account', async () => {
    const [known, unknown] = [newAddress(), newAddress()]
    await new TestBrowser().signUp(known)
    await forgetAttempts()
    outbox.length = 0
    for (const email of [known, unknown]) {
      for (let i = 0; i < 3; i++) expect((await new TestBrowser().askToReset(email)).status).toBe(200)
      expect(await codeOf(await new TestBrowser().askToReset(email))).toEqual({ status: 429, code: 'TOO_MANY_EMAILS' })
      expect((await new TestBrowser().askToSignUp(email.replace('@', '+more@'))).status).toBe(429)
    }
    expect(outbox).toHaveLength(3)
    expect(JSON.stringify(await serverDb().select().from(emailCount))).not.toContain('example.com')
  })

  it('counts one mailbox however its address is written', async () => {
    const name = `dotted${++addresses}`
    const spellings = [name, `d.${name.slice(1)}`, `${name}+food`, `${name.toUpperCase()}`, `do.t.${name.slice(3)}+x`]
    const statuses = []
    for (const spelling of spellings) statuses.push((await new TestBrowser().askToSignUp(`${spelling}@example.com`)).status)
    expect(statuses).toEqual([200, 200, 200, 429, 429])
    expect(outbox).toHaveLength(3)
  })

  it('counts an hour again when it is over', async () => {
    const email = newAddress()
    for (let i = 0; i < 4; i++) await new TestBrowser().askToSignUp(email)
    vi.useFakeTimers({ now: Date.now() + 61 * 60 * 1000, toFake: ['Date'] })
    for (let i = 0; i < 2; i++) expect((await new TestBrowser().askToSignUp(email)).status).toBe(200)
  })

  it('stops one caller', async () => {
    const browser = new TestBrowser()
    for (let i = 0; i < 10; i++) expect((await browser.askToReset(newAddress())).status).toBe(200)
    expect((await browser.askToReset(newAddress())).status).toBe(429)
  })

  it('stops at the day’s total, and sign-ups do not use up what resets need', async () => {
    const known = newAddress()
    await new TestBrowser().signUp(known)
    await serverDb().update(emailCount).set({ count: 60 }).where(eq(emailCount.key, 'total:signUp'))
    outbox.length = 0
    for (const email of [known, newAddress()]) {
      expect(await codeOf(await new TestBrowser().askToSignUp(email))).toEqual({ status: 503, code: 'NO_EMAILS_TODAY' })
    }
    expect((await new TestBrowser().askToReset(known)).status).toBe(200)
    expect(outbox).toHaveLength(1)
  })
})

it('says that a sign-up’s email could not be sent, whoever has the address, and a reset’s only in the log', async () => {
  const [fresh, known] = [newAddress(), newAddress()]
  await new TestBrowser().signUp(known)
  setSendEmail(() => Promise.reject(new EmailRefused('DAILY_QUOTA_EXCEEDED')))
  for (const email of [fresh, known]) {
    const refused = await new TestBrowser().askToSignUp(email)
    expect([refused.status, await refused.json()]).toEqual([503, { code: 'EMAIL_NOT_SENT' }])
  }
  expect((await new TestBrowser().askToReset(known)).status).toBe(200)
  const text = JSON.stringify(logged.map((spy) => spy.mock.calls))
  expect(text).toContain('DAILY_QUOTA_EXCEEDED')
  expect(text).not.toContain(known)

  setSendEmail(keepEmail)
  expect((await new TestBrowser().signUp(fresh)).status).toBe(200)
})

it('answers on the half second, whether or not there is an account', async () => {
  const known = newAddress()
  await new TestBrowser().signUp(known)
  answerTimes.stepMs = 500
  for (const email of [known, newAddress()]) {
    const start = performance.now()
    await new TestBrowser().askToReset(email)
    expect(performance.now() - start).toBeGreaterThan(495)
  }
})

it('deletes a sign-up nobody confirmed for a week, and nothing else', async () => {
  const [forgotten, asked, confirmed] = [newAddress(), newAddress(), newAddress()]
  await new TestBrowser().askToSignUp(forgotten)
  await new TestBrowser().askToSignUp(asked)
  await new TestBrowser().signUp(confirmed)
  await serverDb().update(user).set({ createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) })
  await serverDb().delete(verification)
  await new TestBrowser().askToSignUp(asked)
  await vi.waitFor(async () => {
    const left = (await serverDb().select().from(user)).map((u) => u.email)
    expect(left).not.toContain(forgotten)
    expect(left).toEqual(expect.arrayContaining([asked, confirmed]))
  })
  expect((await serverDb().select().from(account)).length).toBeGreaterThan(0)
  expect((await serverDb().select().from(session)).length).toBeGreaterThan(0)
  expect((await new TestBrowser().setPassword(tokenFor(asked))).status).toBe(200)
})
