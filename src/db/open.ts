import { db } from '@/db/client'
import { isInitialised } from '@/db/app-state'
import { runSeed } from '@/db/seed'
import { rememberStartingLibrary } from '@/services/starting-library'

/** Why the database cannot be used, as far as the person can do something about it. */
export type DatabaseProblem = 'unavailable' | 'full' | 'blocked' | 'outdated' | 'unknown'

/** The stored database was made by a newer version of the app than this page. */
class NewerDatabaseError extends Error {
  override name = 'NewerDatabaseError'
}

const PROBLEM_OF_ERROR: Record<string, DatabaseProblem> = {
  MissingAPIError: 'unavailable',
  SecurityError: 'unavailable',
  // Private windows of some browsers have IndexedDB but refuse to open it.
  InvalidStateError: 'unavailable',
  QuotaExceededError: 'full',
  NewerDatabaseError: 'outdated',
}

/** Dexie wraps the browser's error in its own (`inner`), so the whole chain is looked at. */
export function databaseProblem(error: unknown): DatabaseProblem {
  for (let e: unknown = error; e instanceof Error; e = 'inner' in e ? e.inner : undefined) {
    if (Object.hasOwn(PROBLEM_OF_ERROR, e.name)) return PROBLEM_OF_ERROR[e.name]
  }
  return 'unknown'
}

/** Opens the database, upgrades it if needed and gives a new library its starting data. */
export async function openDatabase(): Promise<void> {
  await db.open()
  // Dexie opens a newer database with this page's older code instead of refusing. IndexedDB counts versions in tenths
  // of Dexie's, and Dexie may add a tenth by itself, so only whole versions count.
  if (Math.floor(db.backendDB().version / 10) > db.verno) {
    db.close()
    throw new NewerDatabaseError('The stored database is newer than this page.')
  }
  const isNew = !(await isInitialised())
  await runSeed()
  if (isNew) await rememberStartingLibrary()
}

/**
 * Tells the caller when tabs get in each other's way: this tab waits for another to let go of an old version
 * (`blocked`), or another tab has a newer version and this one must let go (`outdated`).
 */
export function watchDatabase(onProblem: (problem: 'blocked' | 'outdated') => void): () => void {
  const blocked = () => onProblem('blocked')
  const versionChange = () => {
    onProblem('outdated')
    // Closed for good, unlike Dexie's own handler, which would reopen the newer database with this older code.
    db.close()
    return false
  }
  db.on('blocked', blocked)
  db.on('versionchange', versionChange)
  return () => {
    db.on('blocked').unsubscribe(blocked)
    db.on('versionchange').unsubscribe(versionChange)
  }
}
