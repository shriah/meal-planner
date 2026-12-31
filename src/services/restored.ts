// After a restore every open tab must drop what it holds of the old data: the plan store, an open form, a plan still being
// generated (which would be saved over the restored one). A reload drops all of it, so each tab reloads.

const CHANNEL = 'food-planner.restored'
/** Set for the tab that restored, so it can say so after its reload. */
const JUST_RESTORED_KEY = 'food-planner.just-restored'

/** Reloads every open tab of the app, this one included. Call it once everything stored was replaced. */
export function reloadAllTabs(): void {
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(CHANNEL)
    channel.postMessage(null)
    channel.close()
  }
  window.location.reload()
}

/** `reloadAllTabs` after a restore the person asked for, which this tab confirms after its reload. */
export function announceRestored(): void {
  try {
    sessionStorage.setItem(JUST_RESTORED_KEY, '1')
  } catch {
    // storage blocked: the page reloads without the message
  }
  reloadAllTabs()
}

/** Runs `onRestored` when another tab has restored a snapshot. Returns the function that stops listening. */
export function listenForRestore(onRestored: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {}
  const channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = onRestored
  return () => channel.close()
}

/** Whether this page is the reload after a restore. */
export function wasJustRestored(): boolean {
  try {
    return sessionStorage.getItem(JUST_RESTORED_KEY) !== null
  } catch {
    return false
  }
}

export function forgetJustRestored(): void {
  try {
    sessionStorage.removeItem(JUST_RESTORED_KEY)
  } catch {
    // storage blocked: nothing was set
  }
}
