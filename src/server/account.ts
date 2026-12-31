// What every route about an account does before its work, and how it answers.
import { hasAccounts } from '@/services/account-rules'
import { auth } from './auth'
import { readServerConfig } from './config'
import { logFailure } from './log'
import { RequestRefused, refusalResponse } from './request-guard'

export interface SignedIn {
  accountId: string
  email: string
  /** The renewed session cookie, now and then. Pass it to `answer`, or the session ends however often it is used. */
  cookies: string[]
}

/** Who is asking. Every read and write of account data uses the id from here, never one from the request. */
export async function requireAccount(request: Request): Promise<SignedIn> {
  const { headers, response } = await auth().api.getSession({ headers: request.headers, returnHeaders: true })
  if (!response) throw new RequestRefused(401, 'Sign in to use your account.')
  return { accountId: response.user.id, email: response.user.email, cookies: headers.getSetCookie() }
}

/** Refuses a change asked for by another site. The cookie's `SameSite` already stops most; this does not rely on it. */
export function requireSameOrigin(request: Request): void {
  const own = readServerConfig().origin ?? `${new URL(request.url).protocol}//${request.headers.get('host')}`
  if (request.headers.get('origin') !== own) throw new RequestRefused(403, 'That request did not come from this app.')
}

/** A JSON answer about an account: never kept by the browser or anything between. */
export function answer(body: unknown, { status = 200, cookies = [] }: { status?: number; cookies?: string[] } = {}): Response {
  const response = Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
  for (const cookie of cookies) response.headers.append('Set-Cookie', cookie)
  return response
}

/** Runs a route: a refusal says why, anything else says only that it failed, and is logged without its values. */
export async function handle(what: string, work: () => Promise<Response>): Promise<Response> {
  if (!hasAccounts()) return answer({ error: 'This app has no accounts.' }, { status: 404 })
  try {
    return await work()
  } catch (error) {
    if (error instanceof RequestRefused) return refusalResponse(error)
    logFailure(`${what} failed`, error)
    return answer({ error: 'Something went wrong on our side. Try again.' }, { status: 500 })
  }
}
