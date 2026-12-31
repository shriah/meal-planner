import { z } from 'zod'
import { storedText, storedValue } from '@/lib/stored-value'

// What this browser knows of the account it syncs with. The session itself is a cookie scripts cannot read.

const syncAccountSchema = z.object({
  accountId: z.string(),
  email: z.string(),
  /** The account's revision this browser last had. 0: none yet. */
  revision: z.int().nonnegative(),
  savedAt: z.string().nullable(),
  /** Of the rows as they were when this browser and the account last held the same. Null: never yet. */
  fingerprint: z.string().nullable(),
  /** A save sent and not yet answered. If the account holds it after all, only its reply was lost. */
  sent: z.object({ saveId: z.string(), fingerprint: z.string() }).nullable(),
  /** The planner here was last used with another account, so it is not put into this one without asking. */
  fromOtherAccount: z.boolean(),
})
export type SyncAccount = z.infer<typeof syncAccountSchema>

function parse(text: string): SyncAccount | null {
  try {
    return syncAccountSchema.safeParse(JSON.parse(text)).data ?? null
  } catch {
    return null
  }
}

/** The account in use, or null when nobody is signed in in this browser. */
export const SYNC_ACCOUNT = storedValue('food-planner.account', parse, JSON.stringify)
/** The account last used here, after signing out with the planner kept. */
export const LAST_ACCOUNT = storedValue('food-planner.last-account', parse, JSON.stringify)
/** When something was last changed in this browser's planner. */
export const CHANGED_AT = storedText('food-planner.changed-at')

/** Starts syncing with an account. Coming back to the one last used here carries on from where it was. */
export function connectAccount({ accountId, email }: { accountId: string; email: string }): void {
  const before = SYNC_ACCOUNT.read() ?? LAST_ACCOUNT.read()
  SYNC_ACCOUNT.write(before?.accountId === accountId
    ? { ...before, email }
    : { accountId, email, revision: 0, savedAt: null, fingerprint: null, sent: null, fromOtherAccount: before !== null })
  LAST_ACCOUNT.write(null)
}

/** Stops syncing. `remember` keeps whose planner this is, for when the planner stays: the next account is asked before it takes it. */
export function disconnectAccount({ remember }: { remember: boolean }): void {
  const account = SYNC_ACCOUNT.read()
  LAST_ACCOUNT.write(remember && account ? { ...account, email: '' } : null)
  SYNC_ACCOUNT.write(null)
}
