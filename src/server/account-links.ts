// The two requests that send a link to a mailbox: signing up, and a forgotten password. Either link leads to our page for
// choosing a password. So a password only ever comes from whoever reads the mailbox, and signing up with somebody else's
// address gives nothing. The answers never say whether an address has an account.
import { randomBytes, randomUUID } from 'node:crypto'
import { and, eq, lt, notExists } from 'drizzle-orm'
import { after } from 'next/server'
import { z } from 'zod'
import { linkFragment, SET_PASSWORD_PATH, type EmailProblem } from '@/services/account-rules'
import { answer } from './account'
import { writeAccountEmail, type AccountEmail } from './account-emails'
import { auth, madeLink } from './auth'
import { readServerConfig } from './config'
import { serverDb } from './db/client'
import { plannerSnapshot, user, verification } from './db/schema'
import { sendEmail, type Email } from './email'
import { countEmail, forgetOldCounts, type EmailPurpose } from './email-limits'
import { logFailure } from './log'

/** Hands a request to Better Auth, which checks its origin and how often this caller asks. */
type AskBetterAuth = (body: object) => Promise<Response>

const PURPOSES: Partial<Record<string, EmailPurpose>> = { 'sign-up/email': 'signUp', 'request-password-reset': 'reset' }
/** What an endpoint sends a link for, if it does. */
export const linkPurpose = (path: string) => PURPOSES[path]

const bodySchema = z.object({ email: z.email().max(254) })
const refuse = (code: EmailProblem | 'INVALID_EMAIL', status: number) => answer({ code }, { status })

export async function requestLink(purpose: EmailPurpose, request: Request, body: string, ask: AskBetterAuth): Promise<Response> {
  const email = bodySchema.safeParse(parseJson(body)).data?.email.toLowerCase()
  if (!email) return refuse('INVALID_EMAIL', 400)

  const made: { link?: { token: string; isConfirmed: boolean } } = {}
  const response = await madeLink.run(made, async () => {
    if (purpose === 'reset') return ask({ email })
    // A password nobody has seen; the link sets the real one. For an address already known this changes nothing.
    const signedUp = await ask({ name: '', email, password: randomBytes(32).toString('base64url') })
    // 422: another sign-up for the address was a moment earlier.
    if (signedUp.ok || signedUp.status === 422) await auth().api.requestPasswordReset({ body: { email } })
    return signedUp
  })
  if (!response.ok && response.status !== 422) return response

  // Counted even when there is nothing to send, or the limit would tell.
  const problem = await countEmail(email, purpose)
  if (problem) return refuse(problem, problem === 'TOO_MANY_EMAILS' ? 429 : 503)

  const sent = made.link && send(write(purpose, email, made.link, request))
  if (purpose === 'reset') {
    // Sent once the answer is out: waiting for it would show that there is an account.
    if (sent) after(sent)
  } else {
    // Every sign-up sends an email, so waiting for it and saying that it failed tells nothing.
    if (!sent) throw new Error('A sign-up made no link.')
    if (!(await sent)) return refuse('EMAIL_NOT_SENT', 503)
    after(tidyUp)
  }
  return answer({ status: true })
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function write(purpose: EmailPurpose, to: string, { token, isConfirmed }: { token: string; isConfirmed: boolean }, request: Request): Email {
  const kind: AccountEmail = !isConfirmed ? 'confirm' : purpose === 'signUp' ? 'exists' : 'reset'
  // Always set in production; only development goes by the address it was asked at.
  const origin = readServerConfig().origin ?? new URL(request.url).origin
  const address = `${origin}${SET_PASSWORD_PATH}${linkFragment({ token, email: to, isNew: !isConfirmed })}`
  return { to, key: randomUUID(), ...writeAccountEmail(kind, address) }
}

/** Whether it was sent. */
async function send(email: Email): Promise<boolean> {
  try {
    await sendEmail(email)
    return true
  } catch (error) {
    logFailure('Sending an email failed', error)
    return false
  }
}

const UNCONFIRMED_FOR_MS = 7 * 24 * 60 * 60 * 1000

/** Deletes sign-ups nobody confirmed for a week, unless a link was just sent for one, and counts that are over. */
async function tidyUp(): Promise<void> {
  const db = serverDb()
  try {
    await db.delete(user).where(and(
      eq(user.emailVerified, false),
      lt(user.createdAt, new Date(Date.now() - UNCONFIRMED_FOR_MS)),
      notExists(db.select().from(verification).where(eq(verification.value, user.id))),
      // Accounts from before addresses were confirmed.
      notExists(db.select().from(plannerSnapshot).where(eq(plannerSnapshot.userId, user.id))),
    ))
    await forgetOldCounts()
  } catch (error) {
    logFailure('Tidying up accounts failed', error)
  }
}
