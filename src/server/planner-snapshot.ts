import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { ROW_SCHEMAS } from '@/db/row-schemas'
import { SnapshotSchema, type Snapshot } from '@/services/snapshot-format'
import type { SaveRequest } from '@/services/sync-protocol'
import { serverDb } from './db/client'
import { plannerSnapshot } from './db/schema'

export interface StoredCopy {
  revision: number
  savedAt: string | null
  saveId: string | null
}

const NONE: StoredCopy = { revision: 0, savedAt: null, saveId: null }
const details = { revision: plannerSnapshot.revision, savedAt: plannerSnapshot.savedAt, saveId: plannerSnapshot.saveId }

/** Which copy the account holds, without reading the copy itself. */
export async function copyOf(accountId: string): Promise<StoredCopy> {
  const [row] = await serverDb().select(details).from(plannerSnapshot).where(eq(plannerSnapshot.userId, accountId))
  return row ? { ...row, savedAt: row.savedAt.toISOString() } : NONE
}

export async function snapshotOf(accountId: string): Promise<StoredCopy & { snapshot: Snapshot | null }> {
  const [row] = await serverDb().select({ ...details, data: plannerSnapshot.data }).from(plannerSnapshot).where(eq(plannerSnapshot.userId, accountId))
  if (!row) return { ...NONE, snapshot: null }
  const { data, ...copy } = row
  return { ...copy, savedAt: copy.savedAt.toISOString(), snapshot: SnapshotSchema.parse(JSON.parse(data)) }
}

/** Whether the app could run on these rows. A copy that every device would refuse to load must not replace a good one. */
export function hasUsableRows({ tables }: Snapshot): boolean {
  return Object.entries(ROW_SCHEMAS).every(([table, row]) => !row || z.array(row).safeParse(tables[table] ?? []).success)
}

/**
 * Keeps a copy if it was made from the one held now, and says which copy is held afterwards. One statement decides, so of
 * two saves made from the same revision only one is kept.
 */
export async function saveCopy(accountId: string, { baseRevision, saveId, snapshot }: SaveRequest): Promise<{ kept: boolean; copy: StoredCopy }> {
  const savedAt = new Date()
  const next = { revision: baseRevision + 1, saveId, savedAt, data: JSON.stringify(snapshot) }
  const kept = baseRevision === 0
    ? await serverDb().insert(plannerSnapshot).values({ userId: accountId, ...next }).onConflictDoNothing().returning(details)
    : await serverDb().update(plannerSnapshot).set(next)
      .where(and(eq(plannerSnapshot.userId, accountId), eq(plannerSnapshot.revision, baseRevision))).returning(details)
  if (kept.length === 0) return { kept: false, copy: await copyOf(accountId) }
  return { kept: true, copy: { revision: next.revision, saveId, savedAt: savedAt.toISOString() } }
}
