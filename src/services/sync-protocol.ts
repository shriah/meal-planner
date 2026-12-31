// What the browser and the server say to each other when syncing. Used by both, so neither can drift.
import { z } from 'zod'
import { SnapshotSchema } from './snapshot-format'

/** The largest planner an account holds: about eight years of planned weeks. Hosts often refuse requests over 4.5 MB. */
export const MAX_SYNC_BYTES = 4 * 1024 * 1024

/** The copy an account holds. Revision 0 means none yet. */
const copyInfo = {
  revision: z.int().nonnegative(),
  savedAt: z.iso.datetime().nullable(),
  saveId: z.string().nullable(),
}

/** `GET /api/sync`, and the answer to a save: 200 when it was kept, 409 with the newer copy's details when it was not. */
export const accountCopySchema = z.object({ accountId: z.string(), email: z.string(), ...copyInfo })
export type AccountCopy = z.infer<typeof accountCopySchema>

/** `GET /api/sync/snapshot` */
export const accountSnapshotSchema = z.object({ accountId: z.string(), ...copyInfo, snapshot: SnapshotSchema.nullable() })
export type AccountSnapshot = z.infer<typeof accountSnapshotSchema>

/** `PUT /api/sync/snapshot` */
export const saveRequestSchema = z.strictObject({
  /** The account the browser means to save to. Refused when another one is signed in by now. */
  accountId: z.string(),
  /** The revision this copy was made from. Refused when the account holds a newer one. */
  baseRevision: z.int().nonnegative(),
  saveId: z.uuid(),
  snapshot: SnapshotSchema,
})
export type SaveRequest = z.infer<typeof saveRequestSchema>
