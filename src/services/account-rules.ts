// What the account forms and the server both need to know.

/**
 * Whether this installation has accounts. `NEXT_PUBLIC_ACCOUNTS=off` runs the planner alone, with no database, email or
 * other settings. It is read when the app is built, so changing it takes a new build. Written out, or the build misses it.
 */
export const hasAccounts = () => process.env.NEXT_PUBLIC_ACCOUNTS !== 'off'

export const MIN_PASSWORD_LENGTH = 10
export const MAX_PASSWORD_LENGTH = 128

/** How long the link in an email works. */
export const LINK_MINUTES = 60

/** Where the link in an email leads. */
export const SET_PASSWORD_PATH = '/set-password'

/** What the server says when it cannot send an email. The same whether or not the address has an account. */
export type EmailProblem = 'TOO_MANY_EMAILS' | 'NO_EMAILS_TODAY' | 'EMAIL_NOT_SENT'

/**
 * What a link in an email carries after the `#`, which browsers never send to a server, so it reaches no log. The email is
 * for signing in once the password is set; changing it in the link only makes that fail.
 */
export interface EmailedLink {
  token: string
  email: string
  /** Set when the link finishes a new account, for the words on the page only. */
  isNew: boolean
}

export const linkFragment = ({ token, email, isNew }: EmailedLink) => `#${new URLSearchParams({ token, email, ...(isNew && { new: '1' }) })}`

export function readLinkFragment(fragment: string): EmailedLink | null {
  const params = new URLSearchParams(fragment.replace(/^#/, ''))
  const token = params.get('token')
  const email = params.get('email')
  return token && email ? { token, email, isNew: params.has('new') } : null
}
