'use client'

import { useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { useStoredValue } from '@/lib/stored-value'
import { setPassword, signIn } from '@/services/account-api'
import { readLinkFragment, type EmailedLink } from '@/services/account-rules'
import { startAccount, syncNow, useSyncStatus } from '@/services/sync'
import { SYNC_ACCOUNT } from '@/services/sync-account'
import { CopyChoice } from './CopyChoice'
import { PasswordField } from './PasswordField'
import { AccountAccess } from './AccountAccess'
import { statusText } from './sync-words'
import { useAccountAction } from './use-account-action'
import { ErrorText } from '@/components/patterns/ErrorText'

/** The fragments the page gives itself once the password is set. Kept in the address, as syncing can reload the page. */
const DONE = { created: '#created', changed: '#changed' }

const watch = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

/** Where the link in an email leads. Opening it changes nothing: mail programs open links too. Pressing the button does. */
export function SetPassword() {
  const fragment = useSyncExternalStore(watch, () => window.location.hash, () => null)
  if (fragment === null) return null
  if (fragment === DONE.created) return <Done title="Your account is ready" />
  if (fragment === DONE.changed) return <Done title="Your new password is set" note="Every device was signed out and asks for the new password." />
  const link = readLinkFragment(fragment)
  // By the link, so that opening another one in this tab starts afresh.
  return link ? <ChoosePassword key={fragment} link={link} /> : (
    <Page title="This link is not complete">
      <p>Open it from the email again, or ask for a new one.</p>
      <AccountAccess start="forgot" />
    </Page>
  )
}

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-md space-y-4 px-4 py-8 text-sm sm:px-8">
      <h1 className="text-xl font-semibold font-heading">{title}</h1>
      {children}
    </div>
  )
}

function ChoosePassword({ link: { token, email, isNew } }: { link: EmailedLink }) {
  const [password, setPasswordText] = useState('')
  const [asking, setAsking] = useState(false)
  const { busy, error, run } = useAccountAction()

  const submit = () => run(async () => {
    await setPassword(token, password)
    // From here on the link is used up, whatever happens next.
    const signedIn = await signIn(email, password).catch(() => null)
    window.location.replace(isNew ? DONE.created : DONE.changed)
    // Not signed in: the session this browser may have had is over too, so that is looked at.
    await (signedIn ? startAccount(signedIn) : syncNow({ mayReload: false }))
  })

  if (asking) return <Page title="Get a new link"><AccountAccess email={email} start={isNew ? 'create' : 'forgot'} /></Page>
  return (
    <Page title={isNew ? 'Finish creating your account' : 'Set a new password'}>
      <form className="space-y-4" aria-label="Choose a password" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <p>For <span className="font-medium break-all">{email}</span></p>
        {/* For password managers, which keep a password under the name beside it. */}
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <PasswordField label={isNew ? 'Password' : 'New password'} value={password} onChange={setPasswordText} isNew />
        {!isNew && <p className="text-muted-foreground">Every device signed in to the account is signed out.</p>}
        <ErrorText>{error}</ErrorText>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="lg" className="text-sm" disabled={busy}>{isNew ? 'Create account' : 'Set password'}</Button>
          {error && <Button type="button" size="lg" variant="outline" className="text-sm" disabled={busy} onClick={() => setAsking(true)}>Get a new link</Button>}
        </div>
      </form>
    </Page>
  )
}

function Done({ title, note }: { title: string; note?: string }) {
  const account = useStoredValue(SYNC_ACCOUNT)
  const status = useSyncStatus((s) => s.status)
  const signedIn = account && status.kind !== 'signed-out'
  return (
    <Page title={title}>
      {note && <p>{note}</p>}
      {signedIn ? (
        <>
          <p>This browser is signed in as <span className="font-medium break-all">{account.email}</span>.</p>
          {status.kind === 'choice' ? <CopyChoice choice={status.choice} /> : <p role="status" className="text-muted-foreground">{statusText(status, account.savedAt)}</p>}
          <p>Is your planner in another browser or on another device? Sign in there with the same password, in Settings.</p>
          <Button asChild size="lg" className="text-sm"><Link href="/">Go to your plan</Link></Button>
        </>
      ) : (
        <>
          <p>Sign in with it to start syncing this browser.</p>
          <AccountAccess email={account?.email} hasAccount />
        </>
      )}
    </Page>
  )
}
