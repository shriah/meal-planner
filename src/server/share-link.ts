import { randomBytes } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import type { MakeLink } from '@/services/share-link-protocol'
import { getISOWeekStart } from '@/services/week-utils'
import { SnapshotSchema } from '@/services/snapshot-format'
import { serverDb } from './db/client'
import { plannerSnapshot, shareLink } from './db/schema'
import { weeksToShare, type SharedPlan } from './shared-plan'

/** 256 random bits: nobody finds a link by trying. */
const newToken = () => randomBytes(32).toString('base64url')

export async function tokenOf(accountId: string): Promise<string | null> {
  const [row] = await serverDb().select({ token: shareLink.token }).from(shareLink).where(eq(shareLink.userId, accountId))
  return row?.token ?? null
}

/**
 * Makes the account's link, or replaces the one named. One statement decides, so two devices pressing the button at once
 * end up with the same link instead of the second quietly breaking the first.
 */
export async function makeLink(accountId: string, { replaces, timeZone }: MakeLink): Promise<string | null> {
  const next = { token: newToken(), timeZone, createdAt: new Date() }
  if (replaces === null) await serverDb().insert(shareLink).values({ userId: accountId, ...next }).onConflictDoNothing()
  else await serverDb().update(shareLink).set(next).where(and(eq(shareLink.userId, accountId), eq(shareLink.token, replaces)))
  return tokenOf(accountId)
}

export async function removeLink(accountId: string): Promise<void> {
  await serverDb().delete(shareLink).where(eq(shareLink.userId, accountId))
}

/** What the holder of a link may see, or null when the link is not in use. */
export async function sharedPlanFor(token: string, now = new Date()): Promise<SharedPlan | null> {
  const [row] = await serverDb()
    .select({ timeZone: shareLink.timeZone, savedAt: plannerSnapshot.savedAt, data: plannerSnapshot.data })
    .from(shareLink).leftJoin(plannerSnapshot, eq(plannerSnapshot.userId, shareLink.userId)).where(eq(shareLink.token, token))
  if (!row) return null
  const today = dateIn(row.timeZone, now)
  const tables = row.data ? SnapshotSchema.parse(JSON.parse(row.data)).tables : {}
  return {
    today,
    savedAt: row.savedAt && new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: row.timeZone }).format(row.savedAt),
    ...weeksToShare(tables, getISOWeekStart(new Date(`${today}T00:00:00`))),
  }
}

/** The date somewhere else as YYYY-MM-DD, which is how Swedish writes it. */
const dateIn = (timeZone: string, now: Date) => new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone }).format(now)
