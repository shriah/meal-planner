import { AsyncLocalStorage } from 'node:async_hooks'
import { and, eq } from 'drizzle-orm'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { LINK_MINUTES, MIN_PASSWORD_LENGTH } from '@/services/account-rules'
import { readServerConfig } from './config'
import { serverDb } from './db/client'
import * as schema from './db/schema'
import { logFailure } from './log'

const DAY = 60 * 60 * 24

/** Our route sets this header itself, over anything the caller sent (`src/app/api/auth/[...all]/route.ts`). */
export const CLIENT_ADDRESS_HEADER = 'x-food-planner-client'

/** Holds the link Better Auth makes while a request for one runs, for `account-links.ts` to send. */
export const madeLink = new AsyncLocalStorage<{ link?: { token: string; isConfirmed: boolean } }>()

function createAuth() {
  const { authSecret, origin } = readServerConfig()
  return betterAuth({
    appName: 'Food Planner',
    secret: authSecret,
    // With an https address the cookies are marked secure. Only this origin may change anything.
    ...(origin && { baseURL: origin }),
    database: drizzleAdapter(serverDb(), { provider: 'pg', schema }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      // Also makes a sign-up with a known address look like any other.
      requireEmailVerification: true,
      resetPasswordTokenExpiresIn: LINK_MINUTES * 60,
      revokeSessionsOnPasswordReset: true,
      // Better Auth's own address for the link is not used: it would put the token into a path, and so into logs.
      sendResetPassword: async ({ user, token }) => {
        const made = madeLink.getStore()
        if (made) made.link = { token, isConfirmed: user.emailVerified }
      },
      // Only the mailbox's owner has the link, so using it confirms the address. Other links still in the mailbox stop working.
      onPasswordReset: async ({ user: { id } }) => {
        await serverDb().update(schema.user).set({ emailVerified: true }).where(and(eq(schema.user.id, id), eq(schema.user.emailVerified, false)))
        await serverDb().delete(schema.verification).where(eq(schema.verification.value, id))
      },
    },
    verification: { storeIdentifier: 'hashed' },
    // Kept alive by use, so a phone opened every few weeks stays signed in.
    session: { expiresIn: 60 * DAY, updateAge: DAY },
    user: { deleteUser: { enabled: true } },
    databaseHooks: {
      // We have no use for where a person signs in from, so it is not stored.
      session: { create: { before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }) } },
    },
    hooks: {
      // Better Auth lets a session under a day old delete the account without the password; an open laptop should not.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === '/delete-user' && !ctx.body?.password) throw new APIError('BAD_REQUEST', { code: 'INVALID_PASSWORD', message: 'Invalid password' })
      }),
    },
    // Counted in the database, so the limits hold across restarts and server instances.
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 60,
      customRules: {
        '/sign-in/email': { window: 5 * 60, max: 10 },
        // Each of these two can send an email (`email-limits.ts` has the other limits).
        '/sign-up/email': { window: DAY, max: 10 },
        '/request-password-reset': { window: DAY, max: 10 },
        '/reset-password': { window: 5 * 60, max: 10 },
        '/change-password': { window: 5 * 60, max: 5 },
        '/delete-user': { window: 5 * 60, max: 5 },
      },
    },
    advanced: { ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] } },
    // Messages only: what comes with them can hold addresses and query values.
    logger: { level: 'error', log: (level, message) => { if (typeof message === 'string') console.error(`Accounts (${level}): ${message}`) } },
    onAPIError: { onError: (error) => { if (!(error instanceof APIError) || error.status === 'INTERNAL_SERVER_ERROR') logFailure('Accounts failed', error) } },
    telemetry: { enabled: false },
  })
}

let created: ReturnType<typeof createAuth> | undefined

/** Better Auth with our settings, created on first use so that building the app needs none. */
export const auth = () => (created ??= createAuth())
