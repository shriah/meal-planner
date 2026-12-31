// The real account routes over a database file of their own, called without a network, for tests.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as authRoute from '@/app/api/auth/[...all]/route'
import * as shareLinkRoute from '@/app/api/share-link/route'
import * as syncRoute from '@/app/api/sync/route'
import * as snapshotRoute from '@/app/api/sync/snapshot/route'
import { migrateServerDb, serverDb } from '@/server/db/client'
import { rateLimit } from '@/server/db/schema'

const ORIGIN = 'http://localhost'
type Handler = (request: Request) => Promise<Response>
type Routes = Record<string, Partial<Record<string, Handler>>>

export const routes: Routes = {
  '/api/share-link': shareLinkRoute,
  '/api/sync': syncRoute,
  '/api/sync/snapshot': snapshotRoute,
}

/** Points the server at a new empty database. Call it before anything else; returns the clean-up. */
export async function startServer(): Promise<() => void> {
  const folder = mkdtempSync(join(tmpdir(), 'food-planner-accounts-'))
  process.env.DATABASE_URL = `file:${join(folder, 'test.db')}`
  await migrateServerDb()
  return () => rmSync(folder, { recursive: true, force: true })
}

/** Forgets the sign-in attempts counted so far. */
export const forgetAttempts = () => serverDb().delete(rateLimit)

let addresses = 0

/** One browser: it keeps its cookies and has an address of its own. */
export class TestBrowser {
  readonly cookies = new Map<string, string>()
  private readonly address = `203.0.113.${++addresses}`

  /** The same arguments as `fetch`, with a path of this app. */
  readonly fetch = async (path: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(path), ORIGIN)
    const headers = new Headers({ host: 'localhost', origin: ORIGIN, 'x-forwarded-for': this.address })
    if (this.cookies.size) headers.set('cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '))
    new Headers(init.headers).forEach((value, name) => headers.set(name, value))
    const method = init.method ?? 'GET'
    const request = new Request(url, { ...init, method, headers })
    const handler = url.pathname.startsWith('/api/auth/')
      ? () => authRoute.POST(request, { params: Promise.resolve({ all: url.pathname.slice('/api/auth/'.length).split('/') }) })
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

  signUp = (email: string, password = PASSWORD) => this.send('POST', '/api/auth/sign-up/email', { name: '', email, password })
  signIn = (email: string, password = PASSWORD) => this.send('POST', '/api/auth/sign-in/email', { email, password })
}

export const PASSWORD = 'correct horse battery'
