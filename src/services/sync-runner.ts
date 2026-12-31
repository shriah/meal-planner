import Dexie from 'dexie'
import { db } from '@/db/client'
import { watchStoredValues } from '@/lib/stored-value'
import { usePlanStore } from '@/stores/plan-store'
import { syncNow, useSyncStatus } from './sync'
import { CHANGED_AT, SYNC_ACCOUNT } from './sync-account'

// Decides when to sync. Without an account none of this makes a request.

/** Long enough for a few edits in a row to go up as one save. */
const SETTLE_MS = 3_000
const RETRY_MS = 30_000
/** How often a page left open looks for changes made on another device. */
const LOOK_MS = 5 * 60_000

/** Syncs when the page opens, after changes, when the person or the network comes back, and now and then. */
export function startSyncing(): () => void {
  // Loading another device's changes reloads the app, so it must not happen under someone's hands.
  let used = false
  const onUse = () => { used = true }
  const boardAtRest = () => window.location.pathname === '/' && !document.querySelector('[role="dialog"]') && !usePlanStore.getState().isGenerating

  let settling: ReturnType<typeof setTimeout> | undefined
  const sync = (mayReload = !used) => {
    clearTimeout(settling)
    void syncNow({ mayReload })
  }

  const ownTables = `idb://${db.name}/`
  const onStored = (parts: object) => {
    if (!Object.keys(parts).some((part) => part.startsWith(ownTables))) return
    CHANGED_AT.write(new Date().toISOString())
    clearTimeout(settling)
    settling = setTimeout(sync, SETTLE_MS)
  }
  // Coming back to the page is a moment when a reload loses nothing on the board, where every change is stored at once.
  // Leaving it is the last good moment to save.
  const onVisibility = () => sync(document.visibilityState === 'visible' && (!used || boardAtRest()))
  const onOnline = () => sync()

  // Another tab signed in or out, or settled a choice.
  let account = SYNC_ACCOUNT.read()
  const stopWatching = watchStoredValues(() => {
    const now = SYNC_ACCOUNT.read()
    if (now?.accountId !== account?.accountId || now?.revision !== account?.revision) sync()
    account = now
  })

  let looked = Date.now()
  const timer = setInterval(() => {
    const due = useSyncStatus.getState().status.kind === 'offline' || (document.visibilityState === 'visible' && Date.now() - looked >= LOOK_MS)
    if (!due) return
    looked = Date.now()
    sync()
  }, RETRY_MS)

  Dexie.on('storagemutated', onStored)
  window.addEventListener('pointerdown', onUse, true)
  window.addEventListener('keydown', onUse, true)
  window.addEventListener('online', onOnline)
  document.addEventListener('visibilitychange', onVisibility)
  sync()

  return () => {
    clearTimeout(settling)
    clearInterval(timer)
    stopWatching()
    Dexie.on('storagemutated').unsubscribe(onStored)
    window.removeEventListener('pointerdown', onUse, true)
    window.removeEventListener('keydown', onUse, true)
    window.removeEventListener('online', onOnline)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
