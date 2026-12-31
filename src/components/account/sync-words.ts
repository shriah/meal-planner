import { when } from '@/lib/describe-snapshot'
import type { SyncStatus } from '@/services/sync'

/** What a state of syncing means, in a sentence. `savedAt` is when the account last took a copy. */
export function statusText(status: SyncStatus, savedAt: string | null): string {
  switch (status.kind) {
    case 'off': return 'Checking your account…'
    case 'saved': return savedAt ? `Everything is saved to your account. Last saved ${when(savedAt)}.` : 'Nothing to save yet. What you change is saved to your account.'
    case 'saving': return 'Saving to your account…'
    case 'offline': return 'Your account cannot be reached. Changes are kept here and saved when it answers again.'
    case 'newer': return 'There are newer changes from another device.'
    case 'signed-out': return 'You have been signed out. Changes are kept only in this browser until you sign in again.'
    case 'choice': return 'This browser and your account hold different planners. Choose which one to keep.'
    case 'problem': return status.message
  }
}
