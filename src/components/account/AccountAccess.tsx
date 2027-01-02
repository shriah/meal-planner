'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { signIn } from '@/services/account-api'
import { startAccount } from '@/services/sync'
import { EmailField } from './EmailField'
import { PasswordField } from './PasswordField'
import { RequestLink, type LinkKind } from './RequestLink'
import { useAccountAction } from './use-account-action'
import { ErrorText } from '@/components/patterns/ErrorText'

const TAB = 'h-full px-3 text-sm'

/**
 * Signing in and creating an account, a tab each, as they ask for different things. A forgotten password takes the place of
 * both until it is dealt with. `email` is given when it is known, `start` to begin elsewhere than at signing in, and
 * `hasAccount` where there is one already, so only signing in is offered.
 */
export function AccountAccess({ email: known = '', start, hasAccount = false }: { email?: string; start?: LinkKind; hasAccount?: boolean }) {
  const [view, setView] = useState<LinkKind | 'signIn'>(start ?? 'signIn')
  // Shared, so an address typed in one place is there in the next.
  const [email, setEmail] = useState(known)
  const signInForm = <SignInForm email={email} onEmail={setEmail} onForgot={() => setView('forgot')} />

  if (view === 'forgot') return <RequestLink kind="forgot" email={email} onEmail={setEmail} onBack={() => setView('signIn')} />
  if (hasAccount) return signInForm
  return (
    <Tabs value={view} onValueChange={(next) => setView(next as 'signIn' | 'create')} className="max-w-sm gap-4">
      <TabsList aria-label="Account" className="w-full group-data-horizontal/tabs:h-11">
        <TabsTrigger value="signIn" className={TAB}>Sign in</TabsTrigger>
        <TabsTrigger value="create" className={TAB}>Create account</TabsTrigger>
      </TabsList>
      <TabsContent value="signIn" className="text-sm">{signInForm}</TabsContent>
      <TabsContent value="create" className="text-sm"><RequestLink kind="create" email={email} onEmail={setEmail} /></TabsContent>
    </Tabs>
  )
}

/** Signs in, then starts syncing. */
function SignInForm({ email, onEmail, onForgot }: { email: string; onEmail: (email: string) => void; onForgot: () => void }) {
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAccountAction()
  const submit = () => run(async () => startAccount(await signIn(email.trim(), password)))
  return (
    <form className="max-w-sm space-y-4" aria-label="Sign in" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <EmailField value={email} onChange={onEmail} />
      <div>
        <PasswordField label="Password" value={password} onChange={setPassword} />
        <Button type="button" variant="link" className="h-11 px-0 text-sm font-normal text-muted-foreground" disabled={busy} onClick={onForgot}>Forgot password?</Button>
      </div>
      <ErrorText>{error}</ErrorText>
      <Button type="submit" size="lg" className="w-full text-sm" disabled={busy}>Sign in</Button>
    </form>
  )
}
