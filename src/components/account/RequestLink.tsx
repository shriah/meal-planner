'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { requestAccount, requestPasswordReset } from '@/services/account-api'
import { EmailField } from './EmailField'
import { useAccountAction } from './use-account-action'
import { ErrorText } from '@/components/patterns/ErrorText'

const KINDS = {
  create: {
    title: 'Create an account',
    request: requestAccount,
    about: (
      <>
        <p>We send you a link. Open it to choose a password; then your planner starts saving to the account.</p>
        <p>
          Your dishes, rules and plans will be stored on our server. <Link href="/privacy" className="underline underline-offset-4">Privacy</Link>
        </p>
      </>
    ),
    sent: (email: React.ReactNode) => <>We sent a link to {email}. Open it to choose a password.</>,
    after: 'You can go on planning here meanwhile. If you open the link on another device, come back and sign in here with the password you chose.',
  },
  forgot: {
    title: 'Set a new password',
    request: requestPasswordReset,
    about: <p>We send you a link to set a new password. Every device is then signed out.</p>,
    // Whether there is an account is not said.
    sent: (email: React.ReactNode) => <>If {email} has an account, a link to set a new password is on its way.</>,
    after: 'If you open the link on another device, come back and sign in here with the new password.',
  },
} as const
export type LinkKind = keyof typeof KINDS

/** Asks for an email with a link, for a new account or a forgotten password, and says what to do with it. */
export function RequestLink({ kind, email, onEmail, onBack }: {
  kind: LinkKind
  email: string
  onEmail: (email: string) => void
  /** Back to signing in, where no tab leads there. */
  onBack?: () => void
}) {
  const { title, request, about, sent, after } = KINDS[kind]
  /** The address it was last sent to. */
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [times, setTimes] = useState(0)
  const { busy, error, run } = useAccountAction()

  const send = (address: string) => run(async () => {
    await request(address)
    setSentTo(address)
    setTimes((n) => n + 1)
  })
  const problem = <ErrorText>{error}</ErrorText>
  const back = onBack && <Button type="button" size="lg" variant="ghost" className="text-sm" disabled={busy} onClick={onBack}>Back to sign in</Button>

  if (sentTo) {
    return (
      <div role="group" aria-label="Check your email" className="max-w-sm space-y-4">
        <div role="status" className="space-y-2">
          <p className="font-medium">Check your email</p>
          <p>{sent(<span className="font-medium break-all">{sentTo}</span>)}{times > 1 && ' We have sent it again.'}</p>
        </div>
        <p className="text-muted-foreground">{after}</p>
        <p className="text-muted-foreground">Nothing after a few minutes? Look in spam, check the address, or send it again.</p>
        {problem}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="lg" variant="outline" className="text-sm" disabled={busy} onClick={() => void send(sentTo)}>Send it again</Button>
          <Button type="button" size="lg" variant="ghost" className="text-sm" disabled={busy} onClick={() => setSentTo(null)}>Change the address</Button>
          {back}
        </div>
      </div>
    )
  }

  return (
    <form className="max-w-sm space-y-4" aria-label={title} onSubmit={(e) => { e.preventDefault(); void send(email.trim()) }}>
      {onBack && <p className="font-medium">{title}</p>}
      <EmailField value={email} onChange={onEmail} />
      <div className="space-y-2 text-muted-foreground">{about}</div>
      {problem}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="lg" className={cn('text-sm', !onBack && 'w-full')} disabled={busy}>Send the link</Button>
        {back}
      </div>
    </form>
  )
}
