import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { getApiKey, setApiKey } from '@/assistant/key-store'
import { db } from '@/db/client'
import { openDatabase } from '@/db/open'
import { forgetAttempts, PASSWORD, startServer, TestBrowser } from '@/test/accounts-server'
import { changePassword, deleteAccount, endSession, signIn } from './account-api'
import { restoreSnapshot, takeSnapshot, type Snapshot } from './snapshot'
import { setupLibrary } from '@/setup/library'
import { answersFor } from '@/setup/questions'
import { readLibrary } from './library-rows'
import { saveSetup, skipSetup } from './setup-db'
import { isAllSaved, keepAccountCopy, keepThisBrowser, leaveAccount, startAccount, syncNow, useSyncStatus, type Choice } from './sync'
import { SYNC_ACCOUNT } from './sync-account'

// The sync client against the real routes and a real server database. There is one IndexedDB here, so a device is its
// stored rows and `localStorage`, put back when its turn comes. It runs in Node, where a request may state its origin and
// cookies, with the few browser globals the client uses.

class Device {
  readonly browser = new TestBrowser()
  private rows: Snapshot | null = null
  private local = new Map<string, string>()

  static current: Device | undefined

  async use(): Promise<void> {
    if (Device.current === this) return
    const last = Device.current
    if (last) {
      last.rows = await takeSnapshot()
    }
    Device.current = this
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => this.local.get(key) ?? null,
      setItem: (key: string, value: string) => this.local.set(key, value),
      removeItem: (key: string) => this.local.delete(key),
    })
    if (this.rows) await restoreSnapshot(this.rows)
    else {
      await Promise.all(db.tables.map((t) => t.clear()))
      await openDatabase()
    }
    vi.stubGlobal('fetch', this.browser.fetch)
  }
}

const reload = vi.fn()
const kind = () => useSyncStatus.getState().status.kind
const choice = (): Choice => {
  const { status } = useSyncStatus.getState()
  if (status.kind !== 'choice') throw new Error(`No choice to make: ${status.kind}`)
  return status.choice
}
const addDish = (name: string) => db.components.add({ name, part_id: 1 } as never)
/** Answers setup as somebody who changes nothing but the cuisines and says they are vegetarian. */
async function finishSetup(cuisines: readonly string[]) {
  const lib = setupLibrary(await readLibrary(), cuisines)
  await saveSetup(lib, answersFor(lib, { diet: ['veg'] }), new Set(), cuisines)
}
const has = async (name: string) => (await db.components.toArray()).some((c) => c.name === name)
const sync = (mayReload = true) => syncNow({ mayReload })

let emails = 0
let email = ''
let phone: Device
let laptop: Device
let stop: () => Promise<void>
beforeAll(async () => { stop = await startServer() })
afterAll(() => stop())
beforeEach(async () => {
  await forgetAttempts()
  Device.current = undefined
  email = `sync${++emails}@example.com`
  phone = new Device()
  laptop = new Device()
  vi.stubGlobal('window', Object.assign(new EventTarget(), { location: { origin: 'http://localhost', reload } }))
  reload.mockReset()
  await phone.use()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Signs up in the browser in use, link and all. */
async function signUp(address: string, password: string) {
  expect((await Device.current!.browser.signUp(address, password)).status).toBe(200)
  return signIn(address, password)
}

const joinAs = async (device: Device, address = email) => {
  await device.use()
  await startAccount(await signIn(address, PASSWORD))
}
/** The phone has an account holding its one extra dish, and the laptop has the same. */
async function bothSynced() {
  await addDish('Phone dish')
  await startAccount(await signUp(email, PASSWORD))
  await joinAs(laptop)
  reload.mockReset()
}

describe('the first sign-in', () => {
  it('puts the planner here into a new account', async () => {
    await addDish('Phone dish')
    await startAccount(await signUp(email, PASSWORD))
    expect(kind()).toBe('saved')
    expect(SYNC_ACCOUNT.read()).toMatchObject({ email, revision: 1 })
    expect(await isAllSaved()).toBe(true)
  })

  it('replaces an untouched starting library without asking, and reloads', async () => {
    await bothSynced()
    expect(await has('Phone dish')).toBe(true)
    expect(kind()).toBe('saved')
    await sync()
    expect(SYNC_ACCOUNT.read()?.revision).toBe(1)
  })

  it('does not save an untouched starting library, so it never stands in the way', async () => {
    await startAccount(await signUp(email, PASSWORD))
    expect(kind()).toBe('saved')
    expect(SYNC_ACCOUNT.read()?.revision).toBe(0)
    await laptop.use()
    await addDish('Laptop dish')
    await joinAs(laptop)
    expect(kind()).toBe('saved')
    await phone.use()
    await sync()
    expect(await has('Laptop dish')).toBe(true)
  })

  // What a person may have chosen before they sign in. `mine`: whether it is work, which goes to the account and is asked about.
  describe.each([
    ['skipped setup', false, () => skipSetup()],
    ['skipped setup after choosing Italian and a diet', false, () => skipSetup(['italian'], { diet: ['egg'] })],
    ['an empty library', false, () => finishSetup(['own'])],
    ['an answered setup with Italian', true, () => finishSetup(['italian'])],
    ['an answered setup with Indian and Mexican', true, () => finishSetup(['indian', 'mexican'])],
  ] as const)('%s', (_name, mine, start) => {
    it(mine ? 'goes into a new account, and reaches the next device' : 'is not saved to a new account, and gives way to its first planner', async () => {
      await start()
      await startAccount(await signUp(email, PASSWORD))
      expect(kind()).toBe('saved')
      expect(SYNC_ACCOUNT.read()?.revision).toBe(mine ? 1 : 0)
      expect(await isAllSaved()).toBe(true)
      const dishes = await db.components.toArray()
      await laptop.use()
      if (!mine) await addDish('Laptop dish')
      await joinAs(laptop)
      expect(kind()).toBe('saved')
      if (mine) return expect(await db.components.toArray()).toEqual(dishes)
      await phone.use()
      await sync()
      expect((await db.components.toArray()).map((d) => d.name)).toEqual(['Laptop dish'])
    })

    it(mine ? 'is asked about when the account has a planner' : 'is replaced by the planner of the account without asking', async () => {
      await addDish('Phone dish')
      await startAccount(await signUp(email, PASSWORD))
      await laptop.use()
      await start()
      const dishes = await db.components.count()
      await joinAs(laptop)
      expect(kind()).toBe(mine ? 'choice' : 'saved')
      expect(await has('Phone dish')).toBe(!mine)
      if (mine) expect(await db.components.count()).toBe(dishes)
    })

    it('is work once it is changed', async () => {
      await start()
      await addDish('My dish')
      expect(await isAllSaved()).toBe(false)
      await startAccount(await signUp(email, PASSWORD))
      expect(SYNC_ACCOUNT.read()?.revision).toBe(1)
    })
  })

  it('asks when both have work, and changes neither until told', async () => {
    await addDish('Phone dish')
    await startAccount(await signUp(email, PASSWORD))
    await laptop.use()
    await addDish('Laptop dish')
    await joinAs(laptop)

    expect(choice().here.snapshot.tables.components.at(-1)).toMatchObject({ name: 'Laptop dish' })
    expect(choice().account).toMatchObject({ revision: 1 })
    expect(choice().account?.snapshot.tables.components.at(-1)).toMatchObject({ name: 'Phone dish' })
    expect([await has('Laptop dish'), await has('Phone dish'), reload.mock.calls.length]).toEqual([true, false, 0])
    await phone.use()
    await sync()
    expect([await has('Laptop dish'), await has('Phone dish')]).toEqual([false, true])
  })
})

describe('two devices', () => {
  beforeEach(bothSynced)

  it('a change on one reaches the other', async () => {
    await addDish('Laptop dish')
    await sync()
    await phone.use()
    await sync()
    expect(await has('Laptop dish')).toBe(true)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('a newer copy waits when the page is in use', async () => {
    await addDish('Laptop dish')
    await sync()
    await phone.use()
    await sync(false)
    expect(kind()).toBe('newer')
    expect(await has('Laptop dish')).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('the same change on both is not a conflict', async () => {
    const add = () => db.components.add({ id: 500, name: 'Same dish', part_id: 1 } as never)
    await add()
    await sync()
    await phone.use()
    await add()
    await sync()
    expect(kind()).toBe('saved')
    expect(SYNC_ACCOUNT.read()?.revision).toBe(2)
    expect(reload).not.toHaveBeenCalled()
  })

  describe('that both changed', () => {
    beforeEach(async () => {
      await addDish('Laptop dish')
      await sync()
      await phone.use()
      await addDish('Newer phone dish')
      await sync()
    })

    it('keeping this browser’s copy replaces the account’s', async () => {
      await keepThisBrowser(choice())
      expect(kind()).toBe('saved')
      await laptop.use()
      await sync()
      expect([await has('Newer phone dish'), await has('Laptop dish')]).toEqual([true, false])
    })

    it('keeping the account’s copy replaces this browser’s', async () => {
      await keepAccountCopy(choice())
      expect(kind()).toBe('saved')
      expect([await has('Newer phone dish'), await has('Laptop dish')]).toEqual([false, true])
      expect(reload).toHaveBeenCalledOnce()
    })

    it('asks again when the account changed while the person was choosing', async () => {
      const shown = choice()
      await laptop.use()
      await addDish('Later laptop dish')
      await sync()
      await phone.use()
      await keepThisBrowser(shown)
      expect(choice().account?.revision).toBe(3)
    })

    it('asks again when this browser changed while the person was choosing', async () => {
      const shown = choice()
      await addDish('Added in another tab')
      await keepAccountCopy(shown)
      expect(choice().here.snapshot.tables.components.at(-1)).toMatchObject({ name: 'Added in another tab' })
      expect(await has('Added in another tab')).toBe(true)
    })
  })
})

describe('a bad connection', () => {
  beforeEach(async () => {
    await addDish('Phone dish')
    await startAccount(await signUp(email, PASSWORD))
  })

  it('works on offline and catches up later', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    await addDish('Offline dish')
    await sync()
    expect(kind()).toBe('offline')
    expect(await isAllSaved()).toBe(false)
    vi.stubGlobal('fetch', phone.browser.fetch)
    await sync()
    expect(kind()).toBe('saved')
    expect(await isAllSaved()).toBe(true)
  })

  it('knows its own save again when the reply was lost, even after more changes', async () => {
    const { fetch } = phone.browser
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      const response = await fetch(path, init)
      if (init?.method === 'PUT') throw new TypeError('Failed to fetch')
      return response
    })
    await addDish('Second dish')
    await sync()
    expect(kind()).toBe('offline')
    vi.stubGlobal('fetch', fetch)
    await addDish('Third dish')
    await sync()
    expect(kind()).toBe('saved')
    expect(SYNC_ACCOUNT.read()).toMatchObject({ revision: 3, sent: null })
  })

  it('says plainly when the planner is too big, without sending it', async () => {
    const sent = vi.fn(phone.browser.fetch)
    vi.stubGlobal('fetch', sent)
    await db.components.add({ name: 'x'.repeat(5 * 1024 * 1024), part_id: 1 } as never)
    await sync()
    expect(useSyncStatus.getState().status).toMatchObject({ kind: 'problem', message: expect.stringContaining('too big for an account: 5.') })
    expect(sent.mock.calls.filter(([, init]) => init?.method === 'PUT')).toEqual([])
  })

  it('treats a sign-in page in between, or a broken server, as no connection', async () => {
    for (const response of [new Response('<html>Welcome to our Wi-Fi'), new Response('{}', { status: 502 })]) {
      vi.stubGlobal('fetch', async () => response)
      await sync()
      expect(kind()).toBe('offline')
    }
  })
})

describe('leaving', () => {
  beforeEach(bothSynced)

  it('a password changed elsewhere asks this device to sign in again, and then goes on', async () => {
    await changePassword(PASSWORD, 'a different long one')
    await phone.use()
    await addDish('Phone work')
    await sync()
    expect(kind()).toBe('signed-out')
    expect(await has('Phone work')).toBe(true)
    await startAccount(await signIn(email, 'a different long one'))
    expect(kind()).toBe('saved')
    expect(SYNC_ACCOUNT.read()?.revision).toBe(2)
  })

  it('signing out keeps the planner here, and signing in again carries on without asking', async () => {
    await endSession()
    await leaveAccount({ clear: false })
    expect(kind()).toBe('off')
    expect(await has('Phone dish')).toBe(true)
    await addDish('While signed out')
    await joinAs(laptop)
    expect(kind()).toBe('saved')
    expect(SYNC_ACCOUNT.read()?.revision).toBe(2)
  })

  it('signing out can clear this browser, leaving the account as it was', async () => {
    await endSession()
    await leaveAccount({ clear: true })
    expect(await db.components.count()).toBe(0)
    expect(reload).toHaveBeenCalledOnce()
    await openDatabase()
    await joinAs(laptop)
    expect(await has('Phone dish')).toBe(true)
  })

  it('never uploads a database that has not been set up', async () => {
    await Promise.all(db.tables.map((t) => t.clear()))
    await sync()
    await phone.use()
    await sync()
    expect(SYNC_ACCOUNT.read()?.revision).toBe(1)
  })

  it('asks before a kept planner goes into somebody else’s new account', async () => {
    await endSession()
    await leaveAccount({ clear: false })
    const other = `other-${email}`
    await startAccount(await signUp(other, PASSWORD))
    expect(choice().account).toBeNull()
    expect(SYNC_ACCOUNT.read()?.revision).toBe(0)
    await keepAccountCopy(choice())
    expect(await db.components.count()).toBe(0)
    await openDatabase()
    await sync()
    expect(kind()).toBe('saved')
    expect(await has('Phone dish')).toBe(false)
  })

  it('does nothing for a session of another account', async () => {
    await signUp(`other-${email}`, PASSWORD)
    await addDish('Not for them')
    await sync()
    expect(kind()).toBe('signed-out')
    expect(await isAllSaved()).toBe(false)
  })

  it('deleting the account leaves the planner here, and asks before it goes into the next account', async () => {
    await deleteAccount(PASSWORD)
    await leaveAccount({ clear: false })
    expect(await has('Phone dish')).toBe(true)
    await phone.use()
    await sync()
    expect(kind()).toBe('signed-out')
    await laptop.use()
    await startAccount(await signUp(`next-${email}`, PASSWORD))
    expect(choice().account).toBeNull()
    expect(SYNC_ACCOUNT.read()?.revision).toBe(0)
    await keepThisBrowser(choice())
    expect(kind()).toBe('saved')
    expect(await has('Phone dish')).toBe(true)
  })

  it('clearing this browser also removes the Gemini key', async () => {
    setApiKey('a-key')
    await leaveAccount({ clear: false })
    expect(getApiKey()).toBe('a-key')
    await leaveAccount({ clear: true })
    expect(getApiKey()).toBeNull()
  })

  it('does not load another account’s planner when the session changes between two requests', async () => {
    await addDish('Laptop dish')
    await sync()
    const stranger = new TestBrowser()
    await stranger.signUp(`stranger-${email}`)
    const { accountId } = await (await stranger.fetch('/api/sync')).json() as { accountId: string }
    const snapshot = await takeSnapshot()
    await stranger.send('PUT', '/api/sync/snapshot', { accountId, baseRevision: 0, saveId: crypto.randomUUID(), snapshot })
    await phone.use()
    vi.stubGlobal('fetch', (path: string, init?: RequestInit) => (path === '/api/sync/snapshot' ? stranger : phone.browser).fetch(path, init))
    await sync()
    expect(kind()).toBe('signed-out')
    expect(await has('Laptop dish')).toBe(false)
  })
})
