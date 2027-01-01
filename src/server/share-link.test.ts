import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { FORMAT, FORMAT_VERSION, type Snapshot } from '@/services/snapshot-format'
import { forgetAttempts, PASSWORD, startServer, TestBrowser } from '@/test/accounts-server'
import { sharedPlanFor } from './share-link'

const NOW = new Date('2026-12-31T10:00:00Z')

const planner: Snapshot = {
  format: FORMAT, formatVersion: FORMAT_VERSION, databaseVersion: 31, createdAt: NOW.toISOString(),
  tables: {
    parts: [{ id: 7, name: 'Curry', position: 2, varied: true }, { id: 9, name: 'Base', position: 1, varied: true }],
    components: [
      { id: 41, name: 'Rajma', part_id: 7, notes: 'SECRET NOTE', ingredients: ['SECRET INGREDIENT'], tags: {} },
      { id: 42, name: 'Plain Rice', part_id: 9 },
      { id: 43, name: 'SECRET DISH', part_id: 9 },
    ],
    rules: [{ id: 1, name: 'SECRET RULE', enabled: true }],
    saved_plans: [
      {
        id: 1, week_start: '2026-12-28', locks: { 'monday-lunch': [42] },
        slots: { slots: [
          { day: 'monday', meal_slot: 'lunch', parts: { 7: [41], 9: [42] } },
          { day: 'monday', meal_slot: 'dinner', parts: { 7: [], 9: [] } },
          { day: 'tuesday', meal_slot: 'breakfast', parts: {}, skipped: true },
          { day: 'tuesday', meal_slot: 'lunch', parts: { 7: [41], 9: [42, 999] }, leftovers: { 41: 'monday-lunch' } },
        ] },
      },
      { id: 2, week_start: '2027-01-04', locks: {}, slots: { slots: [{ day: 'sunday', meal_slot: 'dinner', parts: { 9: [42] } }] } },
      { id: 3, week_start: '2026-12-21', locks: {}, slots: { slots: [{ day: 'sunday', meal_slot: 'dinner', parts: { 9: [43] } }] } },
    ],
  },
}

let emails = 0
async function signedUp({ planned = true } = {}) {
  const browser = new TestBrowser()
  await browser.signUp(`sharer${++emails}@example.com`)
  if (planned) {
    const { accountId } = await (await browser.fetch('/api/sync')).json() as { accountId: string }
    const saved = await browser.send('PUT', '/api/sync/snapshot', { accountId, baseRevision: 0, saveId: randomUUID(), snapshot: planner })
    expect(saved.status).toBe(200)
  }
  const link = async (method: string, body?: object) => (await (await browser.send(method, '/api/share-link', body)).json() as { token: string | null }).token
  const make = (replaces: string | null = null, timeZone = 'Asia/Kolkata') => link('POST', { replaces, timeZone })
  return { browser, link, make }
}

let stop: () => Promise<void>
beforeAll(async () => { stop = await startServer() })
afterAll(() => stop())
beforeEach(async () => { await forgetAttempts() })

describe('a share link', () => {
  it('shows this week and the next by day, meal and dish name, and nothing else', async () => {
    const { make } = await signedUp()
    const plan = (await sharedPlanFor((await make())!, NOW))!
    expect(plan).toMatchObject({ today: '2026-12-31', thisWeek: { weekStart: '2026-12-28' }, nextWeek: { weekStart: '2027-01-04' } })
    const [monday, tuesday] = plan.thisWeek.days
    expect(monday).toEqual({ day: 'monday', date: '2026-12-28', meals: [
      { meal: 'breakfast', skipped: false, dishes: [] },
      { meal: 'lunch', skipped: false, dishes: [{ name: 'Plain Rice' }, { name: 'Rajma' }] },
      { meal: 'dinner', skipped: false, dishes: [] },
    ] })
    expect(tuesday.meals).toEqual([
      { meal: 'breakfast', skipped: true, dishes: [] },
      { meal: 'lunch', skipped: false, dishes: [{ name: 'Plain Rice' }, { name: 'Rajma', leftOverFrom: 'Monday lunch' }] },
      { meal: 'dinner', skipped: false, dishes: [] },
    ])
    expect(plan.nextWeek.days.at(-1)).toMatchObject({ date: '2027-01-10', meals: [{}, {}, { dishes: [{ name: 'Plain Rice' }] }] })
    // Without the time it was saved, whose minutes could read as one of the dish ids.
    expect(JSON.stringify({ ...plan, savedAt: null })).not.toMatch(/SECRET|sharer|"(id|part|parts|locks)"|4[123]\b/)
  })

  it('counts weeks where the planner lives, not where the server is', async () => {
    const { make } = await signedUp()
    // Sunday evening in UTC is already Monday in India.
    const token = (await make())!
    const sunday = new Date('2027-01-03T20:00:00Z')
    expect(await sharedPlanFor(token, sunday)).toMatchObject({ today: '2027-01-04', thisWeek: { weekStart: '2027-01-04' } })
    const there = (await make(token, 'America/New_York'))!
    expect(await sharedPlanFor(there, sunday)).toMatchObject({ today: '2027-01-03', thisWeek: { weekStart: '2026-12-28' } })
  })

  it('works before anything was saved', async () => {
    const { make } = await signedUp({ planned: false })
    expect(await sharedPlanFor((await make())!, NOW)).toMatchObject({ savedAt: null, thisWeek: { days: [] } })
  })

  it('cannot be guessed, stops when replaced, and stops when switched off', async () => {
    const { link, make } = await signedUp()
    expect(await link('GET')).toBeNull()
    const first = (await make())!
    expect(first).toMatch(/^[\w-]{43}$/)
    expect(await make()).toBe(first)
    const second = (await make(first))!
    expect(second).not.toBe(first)
    // A second device that still shows the first link does not break the new one.
    expect(await make(first)).toBe(second)
    expect(await sharedPlanFor(first, NOW)).toBeNull()
    expect(await sharedPlanFor(second, NOW)).not.toBeNull()
    expect(await link('DELETE')).toBeNull()
    expect(await sharedPlanFor(second, NOW)).toBeNull()
    expect(await link('GET')).toBeNull()
  })

  it('belongs to its account', async () => {
    const a = await signedUp()
    const b = await signedUp()
    const token = (await a.make())!
    expect(await b.link('GET')).toBeNull()
    expect(await b.make(token)).toBeNull()
    await b.link('DELETE')
    expect(await sharedPlanFor(token, NOW)).not.toBeNull()
    for (const method of ['GET', 'POST', 'DELETE']) {
      expect((await new TestBrowser().send(method, '/api/share-link', method === 'POST' ? {} : undefined)).status).toBe(401)
    }
    expect((await a.browser.send('DELETE', '/api/share-link', undefined, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await a.browser.send('POST', '/api/share-link', { replaces: null, timeZone: 'Mars/Olympus' })).status).toBe(400)
  })

  it('goes dead with its account', async () => {
    const { browser, make } = await signedUp()
    const token = (await make())!
    expect((await browser.send('POST', '/api/auth/delete-user', { password: PASSWORD })).status).toBe(200)
    expect(await sharedPlanFor(token, NOW)).toBeNull()
  })
})
