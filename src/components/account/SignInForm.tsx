'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { signIn } from '@/services/account-api'
import { startAccount } from '@/services/sync'
import { EmailField } from './EmailField'
import { PasswordField } from './PasswordField'
import { RequestLink, type LinkKind } from './RequestLink'
import { useAccountAction } from './use-account-action'

/**
 * Signs in, then starts syncing; or asks for the link that creates an account or replaces a password. `email` is given when
 * it is known, `start` to begin with asking for a link.
 */
export function SignInForm({ email: known = '', start = null }: { email?: string; start?: LinkKind | null }) {
  const [asking, setAsking] = useState<LinkKind | null>(start)
  const [email, setEmail] = useState(known)
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAccountAction()

  if (asking) return <RequestLink key={asking} kind={asking} email={email} onEmail={setEmail} onSignIn={() => setAsking(null)} />

  const submit = () => run(async () => startAccount(await signIn(email.trim(), password)))
  return (
    <form className="max-w-sm space-y-4" aria-label="Sign in" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <EmailField value={email} onChange={setEmail} />
      <PasswordField label="Password" value={password} onChange={setPassword} />
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="lg" className="text-sm" disabled={busy}>Sign in</Button>
        <Button type="button" size="lg" variant="ghost" className="text-sm" disabled={busy} onClick={() => setAsking('create')}>Create an account</Button>
        <Button type="button" size="lg" variant="ghost" className="text-sm" disabled={busy} onClick={() => setAsking('forgot')}>Forgot password?</Button>
      </div>
    </form>
  )
}
