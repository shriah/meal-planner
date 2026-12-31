'use client'

import Link from 'next/link'
import { Cloud, CloudAlert, CloudCheck, CloudOff, CloudUpload, type LucideIcon } from 'lucide-react'
import { useStoredValue } from '@/lib/stored-value'
import { useSyncStatus, type SyncStatus } from '@/services/sync'
import { SYNC_ACCOUNT } from '@/services/sync-account'
import { statusText } from './sync-words'

const ICONS: Record<SyncStatus['kind'], LucideIcon> = {
  off: Cloud,
  saved: CloudCheck,
  saving: CloudUpload,
  offline: CloudOff,
  newer: CloudAlert,
  'signed-out': CloudAlert,
  choice: CloudAlert,
  problem: CloudAlert,
}

/** The state of syncing at a glance, on every page. Nothing without an account. */
export function SyncIndicator() {
  const account = useStoredValue(SYNC_ACCOUNT)
  const status = useSyncStatus((s) => s.status)
  if (!account) return null

  const Icon = ICONS[status.kind]
  const label = statusText(status, account.savedAt)
  return (
    <Link href="/settings" aria-label={`Account: ${label}`} title={label} className={`shrink-0 p-1 hover:text-foreground ${Icon === CloudAlert ? 'text-destructive' : 'text-muted-foreground'}`}>
      <Icon className="size-4" />
    </Link>
  )
}
