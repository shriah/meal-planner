'use client'

import { useState } from 'react'
import { SettingsSection } from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { useStoredValue } from '@/lib/stored-value'
import { changePassword, deleteAccount, endSession } from '@/services/account-api'
import { isAllSaved, leaveAccount, syncNow, useSyncStatus } from '@/services/sync'
import { SYNC_ACCOUNT, type SyncAccount } from '@/services/sync-account'
import { CopyChoice } from './CopyChoice'
import { PasswordField } from './PasswordField'
import { AccountAccess } from './AccountAccess'
import { statusText } from './sync-words'
import { useAccountAction } from './use-account-action'

/** The settings page's section for the account: signing in, the state of syncing, and leaving. */
export function AccountSection() {
  const account = useStoredValue(SYNC_ACCOUNT)
  return (
    <SettingsSection id="account" title="Account">
      {account ? <SignedInAccount account={account} /> : (
        <>
          <p className="text-muted-foreground">
            With an account your planner is the same on your phone and laptop, and you can share your week with a link. The app works
            without one.
          </p>
          {window.isSecureContext ? <AccountAccess /> : <p>Open the app at its https address to use an account.</p>}
        </>
      )}
    </SettingsSection>
  )
}

const PANELS = { password: 'Change password', signOut: 'Sign out', delete: 'Delete account' } as const
type Panel = keyof typeof PANELS

function SignedInAccount({ account }: { account: SyncAccount }) {
  const status = useSyncStatus((s) => s.status)
  const [open, setOpen] = useState<Panel | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const finish = (message: string) => { setOpen(null); setDone(message) }

  return (
    <>
      <p>Signed in as <span className="font-medium break-all">{account.email}</span></p>
      {status.kind !== 'choice' && <p role="status" className="text-muted-foreground">{statusText(status, account.savedAt)}</p>}
      {status.kind === 'newer' && <Button size="lg" className="text-sm" onClick={() => void syncNow({ mayReload: true })}>Load them</Button>}
      {status.kind === 'offline' && <Button size="lg" variant="outline" className="text-sm" onClick={() => void syncNow({ mayReload: true })}>Try now</Button>}
      {status.kind === 'choice' && <CopyChoice choice={status.choice} />}
      {status.kind === 'signed-out' && <AccountAccess email={account.email} hasAccount />}
      {done && <p role="status" className="font-medium">{done}</p>}

      <div className="flex flex-wrap gap-2">
        {(Object.keys(PANELS) as Panel[]).filter((panel) => panel === 'signOut' || status.kind !== 'signed-out').map((panel) => (
          <Button key={panel} size="lg" variant="outline" className="text-sm" aria-expanded={open === panel} onClick={() => { setDone(null); setOpen(open === panel ? null : panel) }}>
            {PANELS[panel]}
          </Button>
        ))}
      </div>
      {open === 'password' && <ChangePassword onDone={() => finish('Password changed. Your other devices were signed out.')} />}
      {open === 'signOut' && <SignOut />}
      {open === 'delete' && <DeleteAccount />}
    </>
  )
}

function ChangePassword({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const { busy, error, run } = useAccountAction()
  const submit = () => run(async () => {
    await changePassword(current, next)
    onDone()
  })
  return (
    <form aria-label="Change password" className="max-w-sm space-y-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <PasswordField label="Current password" value={current} onChange={setCurrent} />
      <PasswordField label="New password" value={next} onChange={setNext} isNew />
      <p className="text-muted-foreground">Your other devices are signed out and ask for the new password.</p>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <Button type="submit" size="lg" className="text-sm" disabled={busy}>Change password</Button>
    </form>
  )
}

function SignOut() {
  const { busy, error, run } = useAccountAction()
  const [unsaved, setUnsaved] = useState(false)

  const leave = (clear: boolean) => run(async () => {
    if (clear && !unsaved) {
      await syncNow({ mayReload: false })
      if (!(await isAllSaved())) return setUnsaved(true)
    }
    await endSession()
    await leaveAccount({ clear })
  })

  return (
    <div role="group" aria-label="Sign out" className="space-y-3">
      <p className="text-muted-foreground">
        Your planner can stay in this browser, no longer saved to your account. On a shared computer, delete it from this browser; your account keeps it. That also
        deletes a Gemini key saved here.
      </p>
      {unsaved && <p role="alert" className="text-destructive">Some changes here are not in your account. Deleting them from this browser loses them for good.</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="lg" className="text-sm" disabled={busy} onClick={() => void leave(false)}>Sign out, keep it here</Button>
        <Button size="lg" variant="destructive" className="text-sm" disabled={busy} onClick={() => void leave(true)}>
          {unsaved ? 'Lose the changes and sign out' : 'Sign out and delete it here'}
        </Button>
      </div>
    </div>
  )
}

function DeleteAccount() {
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAccountAction()
  const submit = () => run(async () => {
    await deleteAccount(password)
    await leaveAccount({ clear: false })
  })
  return (
    <form aria-label="Delete account" className="max-w-sm space-y-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <p className="text-muted-foreground">
        This deletes your account, the planner stored in it and your share link. It cannot be undone. The planner in this browser stays.
      </p>
      <PasswordField label="Password" value={password} onChange={setPassword} />
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <Button type="submit" size="lg" variant="destructive" className="text-sm" disabled={busy}>Delete account</Button>
    </form>
  )
}
