// Sending one email. Whoever delivers it is decided here and nowhere else.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { readServerConfig } from './config'

export interface Email {
  to: string
  subject: string
  text: string
  html: string
  /** The same for every try at sending this email, so that a try whose answer was lost does not send it twice. */
  key: string
}
export type SendEmail = (email: Email) => Promise<void>

/** The email was not accepted. `code` says why and holds nothing of the email, so it can be logged. */
export class EmailRefused extends Error {
  override name = 'EmailRefused'
  readonly code: string
  constructor(code: string, options?: ErrorOptions) {
    super('The email was not accepted.', options)
    this.code = code
  }
}

// The start-up code and each route are bundled on their own, as in `db/client.ts`.
const held = globalThis as { foodPlannerSendEmail?: SendEmail }

export const sendEmail: SendEmail = (email) => (held.foodPlannerSendEmail ??= usualSender())(email)

/** Sends with something else from now on, for tests. */
export function setSendEmail(send: SendEmail | undefined): void {
  held.foodPlannerSendEmail = send
}

function usualSender(): SendEmail {
  // Development never sends for real, whatever is set. The build drops this branch from what production runs.
  if (process.env.NODE_ENV !== 'production') return toFolder('.data/outbox')
  const { email } = readServerConfig()
  if (!email) throw new Error('The settings for email are not set.')
  return throughResend(email)
}

/** Writes each email to two files, one a kind. */
const toFolder = (folder: string): SendEmail => async ({ to, subject, text, html }) => {
  await mkdir(folder, { recursive: true })
  const file = join(folder, new Date().toISOString().replaceAll(':', '-'))
  await writeFile(`${file}.html`, html)
  await writeFile(`${file}.txt`, `To: ${to}\nSubject: ${subject}\n\n${text}\n`)
  console.info(`An email was written to ${file}.txt`)
}

const RESEND_URL = 'https://api.resend.com/emails'
const TIMEOUT_MS = 8_000
const RETRY_AFTER_MS = 1_000

/** `name` is a word such as `daily_quota_exceeded`. The message beside it can quote the address, so it is not read. */
const resendError = z.object({ name: z.string().regex(/^[a-z_]{1,60}$/) })

/** Why an answer refuses the email. One that is not Resend's own, as from the network in front of it, is told apart by its error number. */
async function refusalCode(response: Response): Promise<string> {
  const text = await response.text().catch(() => '')
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    const number = /\berror code:? (\d{3,5})\b/i.exec(text)?.[1]
    return `HTTP_${response.status}_NOT_FROM_RESEND${number ? `_${number}` : ''}`
  }
  return resendError.safeParse(body).data?.name.toUpperCase() ?? `HTTP_${response.status}`
}

/** One plain request, tried twice when a second try can help. */
export const throughResend = ({ apiKey, from }: { apiKey: string; from: string }, { url = RESEND_URL, retryAfterMs = RETRY_AFTER_MS } = {}): SendEmail =>
  async ({ key, to, subject, text, html }) => {
    const attempt = async (): Promise<EmailRefused | null> => {
      let response: Response
      try {
        response = await fetch(url, {
          method: 'POST',
          // Resend refuses a request that does not name its program.
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': key, 'User-Agent': 'food-planner/1.0' },
          body: JSON.stringify({ from, to: [to], subject, text, html }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
      } catch (cause) {
        return new EmailRefused('NO_ANSWER', { cause })
      }
      if (response.ok) return null
      return new EmailRefused(await refusalCode(response))
    }
    /** Not the daily or monthly quota, a wrong key or a domain that is not verified: those stay as they are. */
    const mayPass = ({ code }: EmailRefused) => /^(NO_ANSWER|HTTP_5\d\d(_NOT_FROM_RESEND(_\d+)?)?|RATE_LIMIT_EXCEEDED|APPLICATION_ERROR|INTERNAL_SERVER_ERROR|CONCURRENT_IDEMPOTENT_REQUESTS)$/.test(code)

    let failure = await attempt()
    if (failure && mayPass(failure)) {
      await new Promise((resolve) => setTimeout(resolve, retryAfterMs))
      failure = await attempt()
    }
    if (failure) throw failure
  }
