import { create } from 'zustand'
import { clearApiKey } from '@/assistant/key-store'
import { isInitialised } from '@/db/app-state'
import { db } from '@/db/client'
import { forgetLastBackup } from './backup'
import { readAccountCopy, readAccountSnapshot, Refused, saveToAccount, SignedOut, Unreachable } from './account-api'
import { fingerprint } from './fingerprint'
import { reloadAllTabs } from './restored'
import { checkSnapshot, restoreSnapshot, sameTables, SnapshotError, takeSnapshot, type Snapshot } from './snapshot'
import { isStartingLibrary } from './starting-library'
import { CHANGED_AT, connectAccount, disconnectAccount, SYNC_ACCOUNT, type SyncAccount } from './sync-account'
import type { AccountCopy } from './sync-protocol'

// Keeps this browser's planner and the account's copy the same. The copy here is the one the app works on. Whether it
// changed is read from the rows themselves, against their fingerprint at the last sync. When both copies changed, nothing
// is written until the person picks one.

/** Two copies that cannot both be kept. */
export interface Choice {
  here: { snapshot: Snapshot; changedAt: string | null }
  /** Null when the account holds nothing yet, but the planner here was last used with another account. */
  account: { revision: number; savedAt: string | null; snapshot: Snapshot } | null
}

export type SyncStatus =
  | { kind: 'off' | 'saved' | 'saving' | 'offline' | 'newer' | 'signed-out' }
  | { kind: 'choice'; choice: Choice }
  | { kind: 'problem'; message: string }

export const useSyncStatus = create<{ status: SyncStatus }>(() => ({ status: { kind: 'off' } }))

const show = (status: SyncStatus) => { useSyncStatus.setState({ status }) }

/** One sync at a time in this browser: two tabs would otherwise act on the same revision. */
const alone = <T>(work: () => Promise<T>): Promise<T> => navigator.locks.request('food-planner.sync', work)

/** Runs one step of syncing and shows how it ended. Anything that failed leaves both copies as they were. */
async function run(step: (account: SyncAccount) => Promise<SyncStatus>): Promise<void> {
  if (!SYNC_ACCOUNT.read()) return show({ kind: 'off' })
  await alone(async () => {
    const account = SYNC_ACCOUNT.read()
    if (!account) return show({ kind: 'off' })
    try {
      // A database not given its starting data yet, or just cleared, is not a planner somebody emptied.
      if (!(await isInitialised())) return
      show(await step(account))
    } catch (error) {
      show(statusOf(error))
    }
  })
}

const SNAPSHOT_MESSAGES: Partial<Record<SnapshotError['reason'], string>> = {
  newer: 'Your account’s planner was saved by a newer version of the app. Reload the page to get it.',
  'app-outdated': 'The app was updated. Reload the page to go on syncing.',
  'no-room': 'There is not enough storage space in this browser for your account’s planner.',
}

function statusOf(error: unknown): SyncStatus {
  if (error instanceof Unreachable) return { kind: 'offline' }
  if (error instanceof SignedOut) return { kind: 'signed-out' }
  if (error instanceof Refused) return { kind: 'problem', message: error.message }
  if (error instanceof SnapshotError) return { kind: 'problem', message: SNAPSHOT_MESSAGES[error.reason] ?? 'Your account’s planner could not be read. Nothing was changed here.' }
  // The name only: a message can quote what was being stored.
  console.error('Syncing failed:', error instanceof Error ? error.name : typeof error)
  return { kind: 'problem', message: 'Syncing failed. Nothing was changed here. Reload the page to try again.' }
}

/** Compares both copies and brings the older one up to date. `mayReload`: loading the account's copy reloads the app. */
export const syncNow = ({ mayReload }: { mayReload: boolean }) => run((account) => compare(account, mayReload))

async function compare(stored: SyncAccount, mayReload: boolean): Promise<SyncStatus> {
  const copy = await readAccountCopy()
  if (copy.accountId !== stored.accountId) throw new SignedOut('Another account is signed in.')
  const account = withLostReply(stored, copy)

  const here = await takeSnapshot()
  const now = await fingerprint(here.tables)
  const changed = account.fingerprint === null ? !(await isStartingLibrary(here.tables)) : now !== account.fingerprint
  if (copy.revision === account.revision) {
    if (!changed) return { kind: 'saved' }
    if (account.fromOtherAccount) return { kind: 'choice', choice: { here: described(here), account: null } }
    return upload(account, here, copy.revision)
  }
  if (!changed && !mayReload) return { kind: 'newer' }

  const theirs = await loadAccountCopy(copy)
  if (!theirs) return { kind: 'offline' }
  if (sameTables(here.tables, theirs.snapshot.tables)) return agree(account, theirs, now)
  if (changed) return { kind: 'choice', choice: { here: described(here), account: theirs } }
  return replaceHere(account, theirs, here)
}

/** Whether the account's copy is one this browser sent, whose reply never arrived: then it was kept after all. */
function withLostReply(account: SyncAccount, copy: AccountCopy): SyncAccount {
  if (!account.sent || account.sent.saveId !== copy.saveId) return account
  const { sent, ...rest } = account
  const kept: SyncAccount = { ...rest, revision: copy.revision, savedAt: copy.savedAt, fingerprint: sent.fingerprint, sent: null, fromOtherAccount: false }
  SYNC_ACCOUNT.write(kept)
  return kept
}

/** Remembers that both copies are the same as of this revision. */
function agree(account: SyncAccount, { revision, savedAt }: Pick<AccountCopy, 'revision' | 'savedAt'>, print: string): SyncStatus {
  loaded = undefined
  SYNC_ACCOUNT.write({ ...account, revision, savedAt, fingerprint: print, sent: null, fromOtherAccount: false })
  return { kind: 'saved' }
}

async function upload(account: SyncAccount, snapshot: Snapshot, baseRevision: number): Promise<SyncStatus> {
  show({ kind: 'saving' })
  const print = await fingerprint(snapshot.tables)
  const saveId = crypto.randomUUID()
  SYNC_ACCOUNT.write({ ...account, sent: { saveId, fingerprint: print } })
  const { kept, copy } = await saveToAccount({ accountId: account.accountId, baseRevision, saveId, snapshot })
  if (kept) return agree(account, copy, print)
  // Another device saved in the meantime: compare with its copy.
  SYNC_ACCOUNT.write({ ...account, sent: null })
  return compare({ ...account, sent: null }, false)
}

type AccountSide = NonNullable<Choice['account']>
/** The last copy read, by the id of the save that made it: a revision number alone could be another account's. */
let loaded: { saveId: string; side: AccountSide } | undefined

/** The account's copy as it would be stored here, read once however often a choice is looked at again. */
async function loadAccountCopy(current: AccountCopy): Promise<AccountSide | null> {
  if (loaded && loaded.saveId === current.saveId) return loaded.side
  const { accountId, snapshot, revision, savedAt, saveId } = await readAccountSnapshot()
  if (accountId !== current.accountId) throw new SignedOut('Another account is signed in.')
  if (!snapshot || !saveId) return null
  const side = { revision, savedAt, snapshot: await checkSnapshot(snapshot) }
  loaded = { saveId, side }
  return side
}

async function replaceHere(account: SyncAccount, theirs: AccountSide, here: Snapshot): Promise<SyncStatus> {
  // Something was changed here since it was read: start again with that.
  if (!(await restoreSnapshot(theirs.snapshot, db, here.tables))) return compare(account, false)
  const status = agree(account, theirs, await fingerprint((await takeSnapshot()).tables))
  reloadAllTabs()
  return status
}

/** Settles a choice with the planner as it is here now. Refused by the server if the account has changed again since. */
export const keepThisBrowser = ({ account: theirs }: Choice) => run(async (account) => upload(account, await takeSnapshot(), theirs?.revision ?? 0))

/** Settles a choice with the account's copy; an account with none starts here with a new library. */
export const keepAccountCopy = ({ here, account: theirs }: Choice) => run(async (account) => {
  if (theirs) return replaceHere(account, theirs, here.snapshot)
  SYNC_ACCOUNT.write({ ...account, fromOtherAccount: false })
  await clearPlanner()
  return { kind: 'saved' }
})

/** Starts syncing with the account just signed in to. */
export async function startAccount(account: { accountId: string; email: string }): Promise<void> {
  // Not while a sync runs: it would write its own account back when it ends.
  await alone(async () => connectAccount(account))
  await syncNow({ mayReload: true })
}

/** Stops syncing once the session has ended. `clear` also deletes the planner from this browser. */
export async function leaveAccount({ clear }: { clear: boolean }): Promise<void> {
  await alone(async () => {
    disconnectAccount({ remember: !clear })
    show({ kind: 'off' })
    if (clear) await clearPlanner()
  })
}

/** Whether the account holds everything stored here, as far as this browser knows. */
export async function isAllSaved(): Promise<boolean> {
  const account = SYNC_ACCOUNT.read()
  const { tables } = await takeSnapshot()
  return account?.fingerprint === await fingerprint(tables) || isStartingLibrary(tables)
}

/** Deletes the planner from this browser, and the Gemini key, which the next person must not use. Every tab reloads into a new library. */
async function clearPlanner(): Promise<void> {
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((table) => table.clear())))
  CHANGED_AT.write(null)
  forgetLastBackup()
  clearApiKey()
  reloadAllTabs()
}

const described = (snapshot: Snapshot): Choice['here'] => ({ snapshot, changedAt: CHANGED_AT.read() ?? newestDate(snapshot) })

/** For a planner changed before this browser noted when: the newest date in its rows. */
function newestDate({ tables }: Snapshot): string | null {
  const dates = Object.values(tables).flat().flatMap((row) => [row.updated_at, row.created_at]).filter((date) => typeof date === 'string')
  return dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null
}
