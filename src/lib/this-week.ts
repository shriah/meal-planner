import { useSyncExternalStore } from 'react'
import { getISOWeekStart } from '@/services/week-utils'
import { ALL_DAYS, type DayOfWeek } from '@/types/plan'

const readThisWeek = () => getISOWeekStart(new Date())
// `getDay` counts from Sunday, a plan from Monday.
const readToday = () => ALL_DAYS[(new Date().getDay() + 6) % 7]

/** The day and the week can only turn over unnoticed while the tab is in the background, so they are read again on return. */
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

/** Today, kept right in a tab left open overnight. */
export function useToday(): DayOfWeek {
  return useSyncExternalStore(subscribe, readToday, readToday)
}
