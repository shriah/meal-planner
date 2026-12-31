import { createHmac, randomUUID } from 'node:crypto'
import type { GenericEndpointContext } from 'better-auth'
import { APIError } from 'better-auth/api'
import { sql } from 'drizzle-orm'
import { serverDb } from './db/client'
import { rateLimit } from './db/schema'

// Better Auth counts tries per network address, which does nothing against one account being tried from many addresses.
// This counts them per account. So that a stranger's guesses cannot keep the owner out, a browser that has signed in to the
// account before is counted apart from all others; it is known by a signed cookie (OWASP calls this a device cookie).

/** Less than the longest window in `auth.ts`: Better Auth deletes older counts from the table they share. */
const WINDOW_MS = 60 * 60 * 1000
export const SIGN_INS_PER_ACCOUNT = 100

/** Stands for an email in the table and the cookie without giving it away. The same for every spelling Better Auth takes. */
const emailMark = (email: string, secret: string) => createHmac('sha256', secret).update(`sign-in:${email.toLowerCase()}`).digest('base64url')

/** Counts a try before the password is looked at. One statement, so tries at the same moment are all counted. */
async function maySignIn(mark: string, isKnownBrowser: boolean): Promise<boolean> {
  const now = Date.now()
  const isOver = sql`${rateLimit.lastRequest} <= ${now - WINDOW_MS}::bigint`
  // `lastRequest` stays at the first try, so the count ends an hour after it however many follow.
  const [{ count }] = await serverDb().insert(rateLimit)
    .values({ id: randomUUID(), key: `${isKnownBrowser ? 'known' : 'other'}|${mark}`, count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`case when ${isOver} then 1 else least(${rateLimit.count}, ${SIGN_INS_PER_ACCOUNT}) + 1 end`,
        lastRequest: sql`case when ${isOver} then ${now}::bigint else ${rateLimit.lastRequest} end`,
      },
    })
    .returning({ count: rateLimit.count })
  return count <= SIGN_INS_PER_ACCOUNT
}

const cookie = ({ context }: GenericEndpointContext) => context.createAuthCookie('known_browser', { maxAge: 365 * 24 * 60 * 60 })

/** Run before a sign-in: refuses it when the account has had too many tries. */
export async function limitSignIn(ctx: GenericEndpointContext): Promise<void> {
  const email: unknown = ctx.body?.email
  if (typeof email !== 'string') return
  const { secret } = ctx.context
  const mark = emailMark(email, secret)
  const isKnownBrowser = await ctx.getSignedCookie(cookie(ctx).name, secret) === mark
  if (!(await maySignIn(mark, isKnownBrowser))) throw new APIError('TOO_MANY_REQUESTS', { message: 'Too many requests. Please try again later.' })
}

/** Run after every request to Better Auth: marks the browser as the account's own whenever it was given a session. */
export async function rememberBrowser(ctx: GenericEndpointContext): Promise<void> {
  const { newSession } = ctx.context
  if (newSession) await rememberBrowserOf(ctx, newSession.user.email)
}

/** Marks the browser as one that belongs to an account. */
export async function rememberBrowserOf(ctx: GenericEndpointContext, email: string): Promise<void> {
  const { secret } = ctx.context
  const { name, attributes } = cookie(ctx)
  await ctx.setSignedCookie(name, emailMark(email, secret), secret, attributes)
}
