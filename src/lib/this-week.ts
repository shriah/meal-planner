import { useSyncExternalStore } from 'react'
import { getISOWeekStart } from '@/services/week-utils'

const readThisWeek = () => getISOWeekStart(new Date())

/** The week can only turn over unnoticed while the tab is in the background, so it is read again on return. */
function subscribe(onChange: () => void): () => void {
  document.addEventListener('visibilitychange', onChange)
  window.addEventListener('focus', onChange)
  return () => {
    document.removeEventListener('visibilitychange', onChange)
    window.removeEventListener('focus', onChange)
  }
}

/** The Monday that starts the current week, kept right in a tab left open into the next one. */
export function useThisWeek(): string {
  return useSyncExternalStore(subscribe, readThisWeek, readThisWeek)
}
