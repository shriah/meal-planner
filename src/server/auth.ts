import { APIError, createAuthMiddleware } from 'better-auth/api'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { MIN_PASSWORD_LENGTH } from '@/services/account-rules'
import { readServerConfig } from './config'
import { serverDb } from './db/client'
import * as schema from './db/schema'
import { logFailure } from './log'
import { hashPassword, verifyPassword } from './password'
import { limitSignIn, rememberBrowser } from './sign-in-limit'

const DAY = 60 * 60 * 24

/** Our route sets this header itself, over anything the caller sent (`src/app/api/auth/[...all]/route.ts`). */
export const CLIENT_ADDRESS_HEADER = 'x-food-planner-client'

function createAuth() {
  const { authSecret, origin } = readServerConfig()
  return betterAuth({
    appName: 'Food Planner',
    secret: authSecret,
    // With an https address the cookies are marked secure. Only this origin may change anything.
    ...(origin && { baseURL: origin }),
    database: drizzleAdapter(serverDb(), { provider: 'pg', schema }),
    emailAndPassword: { enabled: true, minPasswordLength: MIN_PASSWORD_LENGTH, password: { hash: hashPassword, verify: verifyPassword } },
    // Kept alive by use, so a phone opened every few weeks stays signed in.
    session: { expiresIn: 60 * DAY, updateAge: DAY },
    user: { deleteUser: { enabled: true } },
    databaseHooks: {
      // We have no use for where a person signs in from, so it is not stored.
      session: { create: { before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }) } },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === '/sign-in/email') await limitSignIn(ctx)
        // Better Auth lets a session under a day old delete the account without the password; an open laptop should not.
        if (ctx.path === '/delete-user' && !ctx.body?.password) throw new APIError('BAD_REQUEST', { code: 'INVALID_PASSWORD', message: 'Invalid password' })
      }),
      after: createAuthMiddleware(rememberBrowser),
    },
    // Counted in the database, so the limits hold across restarts and server instances.
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 60,
      customRules: {
        '/sign-in/email': { window: 5 * 60, max: 10 },
        '/sign-up/email': { window: 60 * 60, max: 10 },
        '/change-password': { window: 5 * 60, max: 5 },
        '/delete-user': { window: 5 * 60, max: 5 },
      },
    },
    advanced: {
      ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] },
      // Stated because Better Auth leaves these checks out under test, and the tests are to see what production does.
      disableOriginCheck: false,
    },
    // Only what a message says up to its first colon: after it, and in what comes with it, are values a caller may have sent.
    logger: { level: 'error', log: (level, message) => { if (typeof message === 'string') console.error(`Accounts (${level}): ${message.split(/[:\n]/)[0]}`) } },
    onAPIError: { onError: (error) => { if (!(error instanceof APIError) || error.status === 'INTERNAL_SERVER_ERROR') logFailure('Accounts failed', error) } },
    telemetry: { enabled: false },
  })
}

let created: ReturnType<typeof createAuth> | undefined

/** Better Auth with our settings, created on first use so that building the app needs none. */
export const auth = () => (created ??= createAuth())
