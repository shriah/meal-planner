'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { useStoredValue } from '@/lib/stored-value'
import { syncNow, useSyncStatus, type SyncStatus } from '@/services/sync'
import { SYNC_ACCOUNT } from '@/services/sync-account'
import { startSyncing } from '@/services/sync-runner'
import { statusText } from './sync-words'

/** The states the person has to do something about. */
const NEEDS_THEM: readonly SyncStatus['kind'][] = ['newer', 'signed-out', 'choice', 'problem']

/** Keeps the planner synced while the app is open, and says so on every page when it needs the person. */
export function SyncNotice() {
  useEffect(startSyncing, [])
  const account = useStoredValue(SYNC_ACCOUNT)
  const status = useSyncStatus((s) => s.status)
  const pathname = usePathname()
  // The settings page has the same words with the controls beside them.
  if (!account || !NEEDS_THEM.includes(status.kind) || pathname === '/settings') return null

  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted px-4 py-2 text-sm sm:px-8">
      <p>{statusText(status, account.savedAt)}</p>
      {status.kind === 'newer'
        ? <Button size="lg" className="text-sm" onClick={() => void syncNow({ mayReload: true })}>Load them</Button>
        : <Button asChild size="lg" variant="outline" className="text-sm"><Link href="/settings">{status.kind === 'choice' ? 'Choose' : 'Open settings'}</Link></Button>}
    </div>
  )
}
