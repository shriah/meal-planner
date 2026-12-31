import { storedText, useStoredValue } from '@/lib/stored-value'
import { checkSnapshot, MAX_SNAPSHOT_BYTES, parseSnapshot, restoreSnapshot, SnapshotError, takeSnapshot, type Snapshot } from './snapshot'

// Backup files: a snapshot saved to and read from a file, and what this browser remembers about them.

/** When this browser last saved a backup, or the date of the one it restored. About the browser, so not in the data. */
const LAST_BACKUP = storedText('food-planner.last-backup')

/** For a planner that was deleted from this browser. */
export const forgetLastBackup = () => LAST_BACKUP.write(null)

/** The time of the last backup, or null when none was made in this browser. */
export function useLastBackup(): string | null {
  return useStoredValue(LAST_BACKUP)
}

/** Asks the browser not to clear the data when it runs short of space. Firefox asks the person; others decide alone. */
async function askToKeepData(): Promise<void> {
  try {
    await navigator.storage?.persist?.()
  } catch {
    // not allowed here: the data stays as safe as it was
  }
}

/** Hands a snapshot to the browser as a download. */
export function downloadSnapshot(snapshot: Snapshot): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `food-planner-backup-${localDate(new Date(snapshot.createdAt))}.json`
  link.click()
  // Some browsers read the file only after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export async function saveBackupFile(): Promise<void> {
  const snapshot = await takeSnapshot()
  downloadSnapshot(snapshot)
  LAST_BACKUP.write(snapshot.createdAt)
  void askToKeepData()
}

/** The checked snapshot in a chosen file. Throws a `SnapshotError` for a file that cannot be restored. */
export async function readBackupFile(file: File): Promise<Snapshot> {
  if (file.size > MAX_SNAPSHOT_BYTES) throw new SnapshotError('too-large')
  return checkSnapshot(parseSnapshot(await file.text()))
}

export async function restoreBackup(snapshot: Snapshot): Promise<void> {
  await restoreSnapshot(snapshot)
  LAST_BACKUP.write(snapshot.createdAt)
  void askToKeepData()
}

function localDate(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}
