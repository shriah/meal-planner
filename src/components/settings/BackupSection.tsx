'use client'

import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { holds, when } from '@/lib/describe-snapshot'
import { useStoredValue } from '@/lib/stored-value'
import { readBackupFile, restoreBackup, saveBackupFile, useLastBackup } from '@/services/backup'
import { announceRestored, forgetJustRestored, wasJustRestored } from '@/services/restored'
import { SnapshotError, takeSnapshot, type Snapshot } from '@/services/snapshot'
import { SYNC_ACCOUNT } from '@/services/sync-account'
import { Section } from '@/components/patterns/Section'
import { ErrorText } from '@/components/patterns/ErrorText'

export function BackupSection() {
  const lastBackup = useLastBackup()
  const signedIn = useStoredValue(SYNC_ACCOUNT) !== null
  const here = useLiveQuery(() => takeSnapshot().then(holds))
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [chosen, setChosen] = useState<Snapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [restored] = useState(wasJustRestored)
  useEffect(forgetJustRestored, [])

  /** Runs one action at a time. A refused backup says why; anything else says only that `failed`. */
  async function run(action: () => Promise<void>, failed: string) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof SnapshotError ? cause.message : failed)
    } finally {
      setBusy(false)
    }
  }

  const choose = (file: File) => run(async () => {
    setChosen(null)
    setChosen(await readBackupFile(file))
  }, 'The file could not be read.')

  const restore = (snapshot: Snapshot) => run(async () => {
    await restoreBackup(snapshot)
    announceRestored()
  }, 'The backup could not be restored. Nothing was changed.')

  return (
    <Section id="backup" title="Backup">
      <p className="text-muted-foreground">
        {signedIn
          ? 'Your account holds only the latest copy of your dishes, rules and plans. A file is a copy from an earlier day, and one you can open without your password.'
          : 'Your dishes, rules and plans are kept only in this browser. Clearing its data deletes them, so save a copy now and then.'}
      </p>
      <p>{lastBackup ? `Last backup: ${when(lastBackup)}` : 'No backup yet.'}</p>
      {restored && <p role="status" className="font-medium">Your backup was restored.</p>}

      <div className="flex flex-wrap gap-2">
        <Button size="lg" className="text-sm" disabled={busy} onClick={() => void run(saveBackupFile, 'The backup could not be saved.')}>
          Save to a file
        </Button>
        <Button size="lg" variant="outline" className="text-sm" disabled={busy} onClick={() => fileInput.current?.click()}>
          Restore from a file
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          aria-label="Backup file"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            // Cleared so that choosing the same file again is noticed.
            e.target.value = ''
            if (file) void choose(file)
          }}
        />
      </div>

      <ErrorText>{error}</ErrorText>

      {chosen && (
        <Alert role="group" aria-label="Restore this backup?" className="gap-3 p-4 text-sm">
          <p className="font-medium">Backup from {when(chosen.createdAt)}</p>
          <p>It holds {holds(chosen)}.</p>
          <p>Restoring it replaces everything here now{here && `: ${here}`}. This cannot be undone.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="lg" variant="destructive" className="text-sm" disabled={busy} onClick={() => void restore(chosen)}>
              Replace everything
            </Button>
            <Button size="lg" variant="ghost" className="text-sm" disabled={busy} onClick={() => setChosen(null)}>
              Cancel
            </Button>
          </div>
        </Alert>
      )}
    </Section>
  )
}
