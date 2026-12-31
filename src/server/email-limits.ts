import { createHmac } from 'node:crypto'
import { lt, sql } from 'drizzle-orm'
import type { EmailProblem } from '@/services/account-rules'
import { readServerConfig } from './config'
import { serverDb } from './db/client'
import { emailCount } from './db/schema'

// How many emails can be asked for. Every request counts, whether or not it sends one, so a limit says nothing about whether
// an address has an account. How often one caller may ask is Better Auth's limit (`auth.ts`).

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

export type EmailPurpose = 'signUp' | 'reset'

const PER_ADDRESS = [{ name: 'hour', max: 3, ms: HOUR }, { name: 'day', max: 6, ms: DAY }]
/** Together under the 100 a day of Resend's free plan. Kept apart, so a flood of sign-ups cannot stop people resetting a password. */
const IN_TOTAL: Record<EmailPurpose, number> = { signUp: 60, reset: 30 }

/**
 * The mailbox, as far as an address tells: `asha+food@…` arrives at `asha@…`, and with Gmail so does `a.sha@…`. Where dots do
 * matter, two people share a count, which costs them little. Kept as a hash only the server can make.
 */
function mailboxKey(address: string): string {
  const [name, domain] = address.toLowerCase().split('@')
  const mailbox = `${name.replace(/\+.*$/, '').replaceAll('.', '')}@${domain}`
  return createHmac('sha256', readServerConfig().authSecret).update(`email-count:${mailbox}`).digest('base64url')
}

/** Counts one more and says whether that is within the limit. One statement, so requests at the same moment all count. */
async function isWithin(key: string, max: number, ms: number): Promise<boolean> {
  const now = new Date()
  const expiresAt = new Date(now.getTime() + ms)
  const isOver = lt(emailCount.expiresAt, now)
  const [{ count }] = await serverDb().insert(emailCount).values({ key, count: 1, expiresAt }).onConflictDoUpdate({
    target: emailCount.key,
    set: {
      count: sql`case when ${isOver} then 1 else ${emailCount.count} + 1 end`,
      expiresAt: sql`case when ${isOver} then excluded.expires_at else ${emailCount.expiresAt} end`,
    },
  }).returning({ count: emailCount.count })
  return count <= max
}

/** Counts a request for an email. Gives the reason when it must not be sent. */
export async function countEmail(address: string, purpose: EmailPurpose): Promise<EmailProblem | null> {
  const mailbox = mailboxKey(address)
  for (const { name, max, ms } of PER_ADDRESS) {
    if (!(await isWithin(`${name}:${mailbox}`, max, ms))) return 'TOO_MANY_EMAILS'
  }
  // Last, so what is refused above does not use up everybody's.
  return await isWithin(`total:${purpose}`, IN_TOTAL[purpose], DAY) ? null : 'NO_EMAILS_TODAY'
}

export async function forgetOldCounts(): Promise<void> {
  await serverDb().delete(emailCount).where(lt(emailCount.expiresAt, new Date()))
}
