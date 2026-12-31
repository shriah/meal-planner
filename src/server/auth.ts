import { AsyncLocalStorage } from 'node:async_hooks'
import { and, eq } from 'drizzle-orm'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { betterAuth, type GenericEndpointContext } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { LINK_MINUTES, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '@/services/account-rules'
import { readServerConfig } from './config'
import { serverDb } from './db/client'
import * as schema from './db/schema'
import { logFailure } from './log'
import { hashPassword, verifyPassword } from './password'
import { limitSignIn, rememberBrowser, rememberBrowserOf } from './sign-in-limit'
import { isEasyToGuess } from './weak-password'

const DAY = 60 * 60 * 24

/** Our route sets this header itself, over anything the caller sent (`src/app/api/auth/[...all]/route.ts`). */
export const CLIENT_ADDRESS_HEADER = 'x-food-planner-client'

/** What Better Auth's callbacks learned during one request, for the code around it. */
export interface RequestFacts {
  /** The link it made, for `account-links.ts` to send. */
  link?: { token: string; isConfirmed: boolean }
  /** Whose password was set through a link. */
  passwordSetFor?: string
  /** The hash of the password the request rests on: the one it was checked against, or has set since. */
  passwordHash?: string
}
export const requestFacts = new AsyncLocalStorage<RequestFacts>()

/** Whose password a request is about to set, or null when it will be refused anyway. */
async function emailOfNewPassword(ctx: GenericEndpointContext): Promise<string | null> {
  if (ctx.path === '/change-password') return (await getSessionFromCtx(ctx))?.user.email ?? null
  const link = await ctx.context.internalAdapter.findVerificationValue(`reset-password:${ctx.body?.token}`)
  return link && ((await ctx.context.internalAdapter.findUserById(link.value))?.email ?? null)
}

/** Passwords are only ever set by these two; the one of a sign-up is ours. Only who may set one is told that it is weak. */
async function refuseWeakPassword(ctx: GenericEndpointContext): Promise<void> {
  const password: unknown = ctx.body?.newPassword
  // Better Auth refuses the wrong lengths.
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) return
  const email = await emailOfNewPassword(ctx)
  if (email !== null && isEasyToGuess(password, email)) throw new APIError('BAD_REQUEST', { code: 'PASSWORD_EASY_TO_GUESS', message: 'Password is easy to guess' })
}

/**
 * Whether the password a request rests on is still the account's. Checking one takes a fifth of a second, and a reset or a
 * change in that time must also stop who knew the old one.
 */
async function isPasswordCurrent(userId: string): Promise<boolean> {
  const hash = requestFacts.getStore()?.passwordHash
  if (!hash) return true
  const found = await serverDb().select({ id: schema.account.id }).from(schema.account).where(and(eq(schema.account.userId, userId), eq(schema.account.password, hash)))
  return found.length > 0
}

/** The links sent for an account so far stop working. */
const endLinks = (userId: string) => serverDb().delete(schema.verification).where(eq(schema.verification.value, userId))

/** Takes back the session a request was given when its password was replaced meanwhile. */
async function refuseOldPassword(ctx: GenericEndpointContext): Promise<void> {
  const { newSession } = ctx.context
  if (!newSession || await isPasswordCurrent(newSession.user.id)) return
  await ctx.context.internalAdapter.deleteSession(newSession.session.token)
  throw new APIError('UNAUTHORIZED', { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' })
}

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
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      password: {
        hash: hashPassword,
        verify: (check) => {
          const facts = requestFacts.getStore()
          if (facts) facts.passwordHash = check.hash
          return verifyPassword(check)
        },
      },
      // Also makes a sign-up with a known address look like any other.
      requireEmailVerification: true,
      resetPasswordTokenExpiresIn: LINK_MINUTES * 60,
      revokeSessionsOnPasswordReset: true,
      // Better Auth's own address for the link is not used: it would put the token into a path, and so into logs.
      sendResetPassword: async ({ user, token }) => {
        const facts = requestFacts.getStore()
        if (facts) facts.link = { token, isConfirmed: user.emailVerified }
      },
      // Only the mailbox's owner has the link, so using it confirms the address. Other links still in the mailbox stop working.
      onPasswordReset: async ({ user: { id, email } }) => {
        await serverDb().update(schema.user).set({ emailVerified: true }).where(and(eq(schema.user.id, id), eq(schema.user.emailVerified, false)))
        await endLinks(id)
        // Again, now that the new password is stored: a sign-in with the old one may have got a session since. A later one is refused.
        await serverDb().delete(schema.session).where(eq(schema.session.userId, id))
        const facts = requestFacts.getStore()
        if (facts) facts.passwordSetFor = email
      },
    },
    verification: { storeIdentifier: 'hashed' },
    // Kept alive by use, so a phone opened every few weeks stays signed in.
    session: { expiresIn: 60 * DAY, updateAge: DAY },
    user: { deleteUser: { enabled: true } },
    databaseHooks: {
      account: {
        update: {
          before: async ({ password }, ctx) => {
            const facts = requestFacts.getStore()
            // Only a password change has checked one before it sets one.
            if (!password || !facts?.passwordHash || !ctx?.context.session) return
            if (!(await isPasswordCurrent(ctx.context.session.user.id))) throw new APIError('BAD_REQUEST', { code: 'INVALID_PASSWORD', message: 'Invalid password' })
            facts.passwordHash = password
          },
        },
      },
      // We have no use for where a person signs in from, so it is not stored.
      session: { create: { before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }) } },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === '/sign-in/email') await limitSignIn(ctx)
        if (ctx.path === '/reset-password' || ctx.path === '/change-password') await refuseWeakPassword(ctx)
        // Better Auth lets a session under a day old delete the account without the password; an open laptop should not.
        if (ctx.path === '/delete-user' && !ctx.body?.password) throw new APIError('BAD_REQUEST', { code: 'INVALID_PASSWORD', message: 'Invalid password' })
      }),
      after: createAuthMiddleware(async (ctx) => {
        await refuseOldPassword(ctx)
        // A link sent before could undo the change: whoever reads the mailbox may be why the password was changed.
        if (ctx.path === '/change-password' && ctx.context.newSession) await endLinks(ctx.context.newSession.user.id)
        await rememberBrowser(ctx)
        // The mailbox's owner: guesses at the old password must not keep them from signing in with the new one.
        const owner = requestFacts.getStore()?.passwordSetFor
        if (owner) await rememberBrowserOf(ctx, owner)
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
