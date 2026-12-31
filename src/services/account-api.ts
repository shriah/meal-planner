import type { z } from 'zod'
import { shareLinkSchema, type MakeLink } from './share-link-protocol'
import { accountCopySchema, accountSnapshotSchema, MAX_SYNC_BYTES, type AccountCopy, type AccountSnapshot, type SaveRequest } from './sync-protocol'

// The browser's side of the account routes.

/** No answer, or none that makes sense: offline, a server in trouble, a hotel's sign-in page. Trying again later may work. */
export class Unreachable extends Error {
  override name = 'Unreachable'
}

/** The session ended: on this device, by a password change elsewhere, or with the account. */
export class SignedOut extends Error {
  override name = 'SignedOut'
}

/** The server understood and said no. The message is written for the person. */
export class Refused extends Error {
  override name = 'Refused'
}

const TIMEOUT_MS = 30_000

/** Sends `body` as JSON; a string is JSON already. */
async function call(method: string, path: string, body?: object | string): Promise<Response> {
  // Better Auth's own refusals carry a code that says more than the status: see `callAuth`.
  const isAuth = path.startsWith('/api/auth/')
  let response: Response
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: typeof body === 'object' ? JSON.stringify(body) : body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (cause) {
    throw new Unreachable('The account could not be reached.', { cause })
  }
  if (response.status === 401 && !isAuth) throw new SignedOut('Signed out.')
  if (response.status >= 500 || (response.status === 429 && !isAuth)) throw new Unreachable('The account could not be reached.')
  return response
}

async function read<T extends z.ZodType>(response: Response, schema: T): Promise<z.output<T>> {
  const parsed = schema.safeParse(await response.json().catch(() => undefined))
  if (!parsed.success) throw new Unreachable('The account’s answer made no sense.', { cause: parsed.error })
  return parsed.data
}

async function refusal(response: Response): Promise<Refused> {
  const body: unknown = await response.json().catch(() => undefined)
  const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string' ? body.error : 'That did not work. Reload the page and try again.'
  return new Refused(message)
}

export async function readAccountCopy(): Promise<AccountCopy> {
  const response = await call('GET', '/api/sync')
  if (!response.ok) throw await refusal(response)
  return read(response, accountCopySchema)
}

export async function readAccountSnapshot(): Promise<AccountSnapshot> {
  const response = await call('GET', '/api/sync/snapshot')
  if (!response.ok) throw await refusal(response)
  return read(response, accountSnapshotSchema)
}

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1)
const tooBig = (size: number) => `Your planner is too big for an account: ${megabytes(size)} MB, and the most is ${megabytes(MAX_SYNC_BYTES)} MB. It stays in this browser and is no longer saved to your account. Keep a backup file instead.`

/** `kept` is false when the account holds a copy this one was not made from; `copy` says which. */
export async function saveToAccount(save: SaveRequest): Promise<{ kept: boolean; copy: AccountCopy }> {
  const text = JSON.stringify(save)
  // Said here rather than by the server: some hosts cut off a large request without a reason.
  const size = new Blob([text]).size
  if (size > MAX_SYNC_BYTES) throw new Refused(tooBig(size))
  const response = await call('PUT', '/api/sync/snapshot', text)
  if (response.status === 413) throw new Refused(tooBig(size))
  if (!response.ok && response.status !== 409) throw await refusal(response)
  return { kept: response.ok, copy: await read(response, accountCopySchema) }
}

async function shareLink(method: 'GET' | 'POST' | 'DELETE', body?: MakeLink): Promise<string | null> {
  const response = await call(method, '/api/share-link', body)
  if (!response.ok) throw await refusal(response)
  return (await read(response, shareLinkSchema)).token
}

/** The token of the account's share link, or null when sharing is off. */
export const readShareLink = () => shareLink('GET')
export const removeShareLink = () => shareLink('DELETE')
/** Makes the link, or replaces the one given. "This week" on the shared page follows this browser's time zone. */
export const makeShareLink = (replaces: string | null) => shareLink('POST', { replaces, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })

/** What Better Auth answers when it refuses, in the app's words. */
const AUTH_MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'The email or the password is not right.',
  INVALID_PASSWORD: 'The password is not right.',
  INVALID_EMAIL: 'That is not an email address.',
  USER_ALREADY_EXISTS: 'There is already an account with this email. Sign in instead.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'There is already an account with this email. Sign in instead.',
  PASSWORD_TOO_SHORT: 'The password is too short.',
  PASSWORD_TOO_LONG: 'The password is too long.',
}

async function callAuth(action: string, body: object): Promise<unknown> {
  const response = await call('POST', `/api/auth/${action}`, body)
  const answer: unknown = await response.json().catch(() => undefined)
  if (response.ok) return answer
  if (response.status === 429) throw new Refused('Too many tries. Wait a few minutes and try again.')
  const code = answer && typeof answer === 'object' && 'code' in answer && typeof answer.code === 'string' ? answer.code : ''
  if (Object.hasOwn(AUTH_MESSAGES, code)) throw new Refused(AUTH_MESSAGES[code])
  if (response.status === 401) throw new SignedOut('Signed out.')
  throw new Refused('That did not work. Reload the page and try again.')
}

export async function signUp(email: string, password: string): Promise<AccountCopy> {
  // Better Auth wants a name; the app has no use for one.
  await callAuth('sign-up/email', { name: '', email, password })
  return readAccountCopy()
}

export async function signIn(email: string, password: string): Promise<AccountCopy> {
  await callAuth('sign-in/email', { email, password })
  return readAccountCopy()
}

/** Ends this browser's session on the server. One that had already ended is fine. */
export async function endSession(): Promise<void> {
  await callAuth('sign-out', {}).catch((error: unknown) => {
    if (!(error instanceof SignedOut)) throw error
  })
}

/** Also signs out every other device. */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await callAuth('change-password', { currentPassword, newPassword, revokeOtherSessions: true })
}

export async function deleteAccount(password: string): Promise<void> {
  await callAuth('delete-user', { password })
}
