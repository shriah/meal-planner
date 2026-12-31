import { LINK_MINUTES } from '@/services/account-rules'

// The words of the emails about accounts. Nothing a person typed goes into a subject, and everything is escaped in the HTML.

interface Words {
  subject: string
  before: string[]
  link: { label: string; to: string }
  after: string[]
}

const EXPIRY = `The link works once, for ${LINK_MINUTES} minutes.`

const WORDS = {
  /** To an address that has no confirmed account. */
  confirm: (to: string): Words => ({
    subject: 'Finish creating your Food Planner account',
    before: ['Somebody, probably you, wants to create a Food Planner account with this email address. Open the link to choose a password.'],
    link: { label: 'Choose a password', to },
    after: [EXPIRY, 'If it was not you, ignore this email. Without the link nobody can use the account.'],
  }),
  /** To the holder of an account, when its address is used to sign up again. */
  exists: (to: string): Words => ({
    subject: 'You already have a Food Planner account',
    before: ['Somebody, probably you, tried to create a Food Planner account with this email address. You already have one: sign in with your password. If you forgot it, open the link to set a new one.'],
    link: { label: 'Set a new password', to },
    after: [EXPIRY, 'If it was not you, ignore this email. Nothing has changed.'],
  }),
  reset: (to: string): Words => ({
    subject: 'Set a new Food Planner password',
    before: ['Somebody, probably you, asked for a new password for your Food Planner account. Open the link to set it. Every device is then signed out.'],
    link: { label: 'Set a new password', to },
    after: [EXPIRY, 'If it was not you, ignore this email. Your password stays as it is.'],
  }),
}
export type AccountEmail = keyof typeof WORDS

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ENTITIES[c])

export function writeAccountEmail(kind: AccountEmail, address: string): { subject: string; text: string; html: string } {
  const { subject, before, link, after } = WORDS[kind](address)
  const paragraphs = (lines: string[]) => lines.map((line) => `<p>${escape(line)}</p>`)
  return {
    subject,
    text: [...before, link.to, ...after, 'Food Planner'].join('\n\n'),
    html: [
      '<!doctype html><html lang="en"><body style="font-family:sans-serif;font-size:16px;line-height:1.5;max-width:32em">',
      ...paragraphs(before),
      `<p><a href="${escape(link.to)}">${escape(link.label)}</a></p>`,
      ...paragraphs([...after, 'Food Planner']),
      '</body></html>',
    ].join('\n'),
  }
}
