// The real account routes over a Postgres database of their own (PGlite, in memory), called without a network, for tests.
import * as authRoute from '@/app/api/auth/[...all]/route'
import * as shareLinkRoute from '@/app/api/share-link/route'
import * as syncRoute from '@/app/api/sync/route'
import * as snapshotRoute from '@/app/api/sync/snapshot/route'
import { serverDb } from '@/server/db/client'
import { openLocalDb } from '@/server/db/local'
import { emailCount, rateLimit, user } from '@/server/db/schema'
import { setSendEmail, type Email } from '@/server/email'
import { answerTimes } from '@/server/even-time'
import { readLinkFragment, SET_PASSWORD_PATH, type EmailedLink } from '@/services/account-rules'

const ORIGIN = 'http://localhost'
type Handler = (request: Request) => Promise<Response>
type Routes = Record<string, Partial<Record<string, Handler>>>

export const routes: Routes = {
  '/api/share-link': shareLinkRoute,
  '/api/sync': syncRoute,
  '/api/sync/snapshot': snapshotRoute,
}

/**
 * Gives the server a new empty database, in memory. Call it before anything else; returns the clean-up. With
 * `TEST_DATABASE_URL` it is a real Postgres instead, already migrated and yours to fill.
 */
export async function startServer(): Promise<() => Promise<void>> {
  answerTimes.stepMs = 0
  setSendEmail(keepEmail)
  const url = process.env.TEST_DATABASE_URL
  if (!url) return openLocalDb('memory://')
  process.env.DATABASE_URL = url
  await serverDb().delete(user)
  return async () => {}
}

/** Forgets the sign-in attempts and the emails counted so far. */
export async function forgetAttempts(): Promise<void> {
  await serverDb().delete(rateLimit)
  await serverDb().delete(emailCount)
}

/** Every email sent, oldest first. */
export const outbox: Email[] = []
export const keepEmail = async (email: Email): Promise<void> => { outbox.push(email) }
export const emailsTo = (address: string) => outbox.filter(({ to }) => to === address)

/** The link in an email, as our page reads it. */
export function linkIn({ text }: Email): EmailedLink {
  const link = new RegExp(`^${ORIGIN}${SET_PASSWORD_PATH}(#\\S+)$`, 'm').exec(text)
  const read = link && readLinkFragment(link[1])
  if (!read) throw new Error('No link in this email.')
  return read
}

let addresses = 0

/** One browser: it keeps its cookies and has an address of its own. */
export class TestBrowser {
  readonly cookies = new Map<string, string>()
  private readonly address = `10.0.${++addresses >> 8}.${addresses & 255}`

  /** The same arguments as `fetch`, with a path of this app. */
  readonly fetch = async (path: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(path), ORIGIN)
    const headers = new Headers({ host: 'localhost', origin: ORIGIN, 'x-forwarded-for': this.address })
    if (this.cookies.size) headers.set('cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '))
    new Headers(init.headers).forEach((value, name) => headers.set(name, value))
    const method = init.method ?? 'GET'
    const request = new Request(url, { ...init, method, headers })
    const handler = url.pathname.startsWith('/api/auth/')
      ? () => authRoute.POST(request, { params: Promise.resolve({ all: url.pathname.slice('/api/auth/'.length).split('/').map(decodeURIComponent) }) })
      : () => routes[url.pathname]?.[method]?.(request) ?? Promise.resolve(new Response(null, { status: 404 }))
    const response = await handler()
    for (const cookie of response.headers.getSetCookie()) {
      const [, name, value, rest] = /^([^=]+)=([^;]*)([\s\S]*)$/.exec(cookie)!
      if (!value || /max-age=0/i.test(rest)) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
    return response
  }

  send(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Response> {
    return this.fetch(path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
  }

  askToSignUp = (email: string) => this.send('POST', '/api/auth/sign-up/email', { email })
  askToReset = (email: string) => this.send('POST', '/api/auth/request-password-reset', { email })
  setPassword = (token: string, newPassword = PASSWORD) => this.send('POST', '/api/auth/reset-password', { token, newPassword })

  /** All of signing up, with the link opened in this browser. */
  async signUp(email: string, password = PASSWORD): Promise<Response> {
    const asked = await this.askToSignUp(email)
    if (!asked.ok) return asked
    const set = await this.setPassword(linkIn(emailsTo(email).at(-1)!).token, password)
    return set.ok ? this.signIn(email, password) : set
  }
  signIn = (email: string, password = PASSWORD) => this.send('POST', '/api/auth/sign-in/email', { email, password })
}

export const PASSWORD = 'correct horse battery'
