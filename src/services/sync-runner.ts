import Dexie from 'dexie'
import { db } from '@/db/client'
import { usePlanStore } from '@/stores/plan-store'
import { syncNow, useSyncStatus } from './sync'
import { CHANGED_AT, SYNC_ACCOUNT } from './sync-account'

// Decides when to sync. Without an account none of this makes a request.

/** Long enough for a few edits in a row to go up as one save. */
const SETTLE_MS = 3_000
/** After no answer: a database that went to sleep needs a few seconds. Then it waits for the person or the network. */
const RETRIES_MS = [5_000, 30_000, 120_000]

/**
 * Syncs when the page opens, after changes, and when the person or the network comes back. Never by the clock: a page left
 * open would keep the server's database awake for nothing.
 */
export function startSyncing(): () => void {
  // Loading another device's changes reloads the app, so it must not happen under someone's hands.
  let used = false
  const onUse = () => { used = true }
  const boardAtRest = () => window.location.pathname === '/' && !document.querySelector('[role="dialog"]') && !usePlanStore.getState().isGenerating

  let settling: ReturnType<typeof setTimeout> | undefined
  let retrying: ReturnType<typeof setTimeout> | undefined
  const sync = async (mayReload = !used, retries = RETRIES_MS) => {
    clearTimeout(settling)
    clearTimeout(retrying)
    settling = undefined
    await syncNow({ mayReload })
    const [wait, ...later] = retries
    if (wait === undefined || useSyncStatus.getState().status.kind !== 'offline') return
    clearTimeout(retrying)
    retrying = setTimeout(() => void sync(!used, later), wait)
  }

  const ownTables = `idb://${db.name}/`
  const onStored = (parts: object) => {
    if (!Object.keys(parts).some((part) => part.startsWith(ownTables))) return
    CHANGED_AT.write(new Date().toISOString())
    clearTimeout(settling)
    settling = setTimeout(() => void sync(), SETTLE_MS)
  }
  const onVisibility = () => {
    // Coming back is a moment when a reload loses nothing on the board, where every change is stored at once.
    if (document.visibilityState === 'visible') void sync(!used || boardAtRest())
    // Leaving is the last good moment to save what has not settled yet.
    else if (settling !== undefined) void sync(false)
  }
  const onOnline = () => void sync()

  // Another tab signed in or out, or settled what this tab is still showing.
  let accountId = SYNC_ACCOUNT.read()?.accountId
  const onOtherTab = ({ key }: StorageEvent) => {
    if (key !== SYNC_ACCOUNT.key) return
    const now = SYNC_ACCOUNT.read()?.accountId
    if (now !== accountId || useSyncStatus.getState().status.kind !== 'saved') void sync()
    accountId = now
  }

  Dexie.on('storagemutated', onStored)
  window.addEventListener('pointerdown', onUse, true)
  window.addEventListener('keydown', onUse, true)
  window.addEventListener('storage', onOtherTab)
  window.addEventListener('online', onOnline)
  document.addEventListener('visibilitychange', onVisibility)
  void sync()

  return () => {
    clearTimeout(settling)
    clearTimeout(retrying)
    Dexie.on('storagemutated').unsubscribe(onStored)
    window.removeEventListener('pointerdown', onUse, true)
    window.removeEventListener('keydown', onUse, true)
    window.removeEventListener('storage', onOtherTab)
    window.removeEventListener('online', onOnline)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
