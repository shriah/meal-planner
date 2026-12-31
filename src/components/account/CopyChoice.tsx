'use client'

import { useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { holds, when } from '@/lib/describe-snapshot'
import { downloadSnapshot } from '@/services/backup'
import { keepAccountCopy, keepThisBrowser, type Choice } from '@/services/sync'
import type { Snapshot } from '@/services/snapshot'

/** Lets the person pick one of two planners that cannot both be kept. Nothing is written before they do. */
export function CopyChoice({ choice }: { choice: Choice }) {
  const [busy, setBusy] = useState(false)
  const { here, account } = choice
  const settle = async (keep: (choice: Choice) => Promise<void>) => {
    setBusy(true)
    await keep(choice)
    setBusy(false)
  }

  return (
    <Alert role="group" aria-label="Choose which planner to keep" className="gap-4 p-4 text-sm">
      <div className="space-y-1">
        <p className="font-medium">Choose which planner to keep</p>
        <p>
          {account
            ? 'This browser and your account hold different planners. They cannot be merged: the one you do not keep is replaced. Save it to a file first if you may want it back.'
            : 'The planner in this browser was last used with another account. Your account holds nothing yet.'}
        </p>
      </div>
      <Copy
        title="In this browser" date={here.changedAt && `Last changed ${when(here.changedAt)}`} snapshot={here.snapshot}
        keep={account ? 'Keep this browser’s' : 'Use it with this account'} busy={busy} onKeep={() => void settle(keepThisBrowser)}
      />
      {account
        ? <Copy
            title="In your account" date={account.savedAt && `Last saved ${when(account.savedAt)}`} snapshot={account.snapshot}
            keep="Keep the account’s" busy={busy} onKeep={() => void settle(keepAccountCopy)}
          />
        : (
          <div className="space-y-2 border-t pt-3">
            <p>Or delete it from this browser and start with a new library.</p>
            <Button size="lg" variant="destructive" className="text-sm" disabled={busy} onClick={() => void settle(keepAccountCopy)}>Start new</Button>
          </div>
        )}
    </Alert>
  )
}

function Copy({ title, date, snapshot, keep, busy, onKeep }: {
  title: string
  date: string | null
  snapshot: Snapshot
  keep: string
  busy: boolean
  onKeep: () => void
}) {
  return (
    <section aria-label={title} className="space-y-2 border-t pt-3">
      <div>
        <h3 className="font-medium">{title}</h3>
        {date && <p>{date}</p>}
        <p className="text-muted-foreground">{holds(snapshot)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="lg" className="text-sm" disabled={busy} onClick={onKeep}>{keep}</Button>
        <Button size="lg" variant="outline" className="text-sm" disabled={busy} onClick={() => downloadSnapshot(snapshot)}>Save it to a file</Button>
      </div>
    </section>
  )
}
