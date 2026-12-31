'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { signIn, signUp } from '@/services/account-api'
import { startAccount } from '@/services/sync'
import { PasswordField } from './PasswordField'
import { useAccountAction } from './use-account-action'

/** Signs in or creates an account, then starts syncing. `email` is given when a session has ended. */
export function SignInForm({ email: known }: { email?: string }) {
  const id = useId()
  const [creating, setCreating] = useState(false)
  const [email, setEmail] = useState(known ?? '')
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAccountAction()

  const submit = () => run(async () => {
    await startAccount(await (creating ? signUp : signIn)(email.trim(), password))
  })

  return (
    <form className="max-w-sm space-y-4" aria-label={creating ? 'Create an account' : 'Sign in'} onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <div className="space-y-1.5">
        <Label htmlFor={id} className="text-sm">Email</Label>
        <Input id={id} type="email" required autoComplete="username" className="h-9 text-sm md:text-sm" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <PasswordField key={String(creating)} label="Password" value={password} onChange={setPassword} isNew={creating} />
      {creating && (
        <div className="space-y-2 text-muted-foreground">
          <p>
            <strong className="font-medium text-foreground">A forgotten password cannot be reset yet.</strong> We could not let you back
            into the account, so keep the password somewhere safe, and save a backup file (below) now and then.
          </p>
          <p>
            Your dishes, rules and plans will be stored on our server. <Link href="/privacy" className="underline underline-offset-4">Privacy</Link>
          </p>
        </div>
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="lg" className="text-sm" disabled={busy}>{creating ? 'Create account' : 'Sign in'}</Button>
        <Button type="button" size="lg" variant="ghost" className="text-sm" disabled={busy} onClick={() => setCreating(!creating)}>
          {creating ? 'I have an account' : 'Create an account'}
        </Button>
      </div>
    </form>
  )
}
