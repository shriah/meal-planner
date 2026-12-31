'use client'

import Link from 'next/link'
import { useLiveQuery } from 'dexie-react-hooks'
import { Settings } from 'lucide-react'
import { db } from '@/db/client'
import { useLastBackup } from '@/services/backup'

/** The way to the settings page, with a dot while there is a planned week and no backup was ever made. */
export function SettingsLink() {
  const lastBackup = useLastBackup()
  const weeks = useLiveQuery(() => db.saved_plans.count(), [], 0)
  const remind = lastBackup === null && weeks > 0
  const label = remind ? 'Settings (no backup yet)' : 'Settings'

  return (
    <Link href="/settings" aria-label={label} title={label} className="relative shrink-0 p-1 text-muted-foreground hover:text-foreground">
      <Settings className="size-4" />
      {remind && <span className="absolute right-0 top-0 size-2 rounded-full bg-primary" />}
    </Link>
  )
}
