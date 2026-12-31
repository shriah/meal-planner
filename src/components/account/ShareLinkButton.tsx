'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Copy, Link2, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { useStoredValue } from '@/lib/stored-value'
import { makeShareLink, readShareLink, removeShareLink } from '@/services/account-api'
import { sharePath } from '@/services/share-link-protocol'
import { useSyncStatus } from '@/services/sync'
import { SYNC_ACCOUNT, type SyncAccount } from '@/services/sync-account'
import { statusText } from './sync-words'
import { useAccountAction } from './use-account-action'

/** On the plan board: a link that always shows the current week, for someone without the app. */
export function ShareLinkButton() {
  const account = useStoredValue(SYNC_ACCOUNT)
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline"><Link2 /> Share link</Button>
      </SheetTrigger>
      <SheetContent side="right" className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-lg">Share your week</SheetTitle>
          <SheetDescription className="text-sm">
            A link for your family or cook. It shows the dishes planned for this week and the next, on any phone, without an account.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-6 pb-6 text-sm">
          {account ? <ManageLink account={account} /> : <NeedsAccount />}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function NeedsAccount() {
  return (
    <>
      <p>
        The link needs an account, because it reads the plan saved there. The account also keeps your planner the same on your
        phone and laptop.
      </p>
      <Button asChild size="lg" className="text-sm"><Link href="/settings">Create an account or sign in</Link></Button>
      <p className="text-muted-foreground">To send only the week you see now, use “Export PNG”. That needs no account.</p>
    </>
  )
}

function ManageLink({ account }: { account: SyncAccount }) {
  const status = useSyncStatus((s) => s.status)
  /** Undefined until the server has said. */
  const [token, setToken] = useState<string | null>()
  const [unread, setUnread] = useState(false)
  const { busy, error, run } = useAccountAction()
  const update = (change: () => Promise<string | null>) => run(async () => setToken(await change()))

  useEffect(() => {
    let closed = false
    readShareLink().then((now) => { if (!closed) setToken(now) }, () => { if (!closed) setUnread(true) })
    return () => { closed = true }
  }, [])

  if (token === undefined) {
    if (!unread) return <p role="status">Looking for your link…</p>
    return (
      <>
        <p role="alert">{status.kind === 'signed-out' ? 'You have been signed out. Sign in again in Settings.' : error ?? 'Your account cannot be reached. Check the connection and try again.'}</p>
        <Button size="lg" variant="outline" className="text-sm" disabled={busy} onClick={() => void update(readShareLink)}>Try again</Button>
      </>
    )
  }

  const shows = 'Whoever has it sees day, meal and dish names. They cannot see your rules, notes, email or other dishes, and cannot change anything.'
  if (token === null) {
    return (
      <>
        <p>{shows}</p>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <Button size="lg" className="text-sm" disabled={busy} onClick={() => void update(() => makeShareLink(null))}>Create the link</Button>
      </>
    )
  }

  const address = `${window.location.origin}${sharePath(token)}`
  return (
    <>
      <Input readOnly aria-label="Share link" value={address} className="h-9 text-sm md:text-sm" onFocus={(e) => e.target.select()} />
      <div className="flex flex-wrap gap-2">
        {typeof navigator.share === 'function' && <Button size="lg" className="text-sm" onClick={() => void send(address)}><Share2 /> Send</Button>}
        <Button size="lg" variant="outline" className="text-sm" onClick={() => void copy(address)}><Copy /> Copy</Button>
        <Button asChild size="lg" variant="outline" className="text-sm"><a href={address} target="_blank" rel="noreferrer">Open</a></Button>
      </div>
      <p>{shows}</p>
      <p>
        It shows the plan last saved to your account, so changes appear there a few seconds after you make them.
        {status.kind !== 'saved' && ` Now: ${statusText(status, account.savedAt)}`}
      </p>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="space-y-2 border-t pt-4">
        <p className="text-muted-foreground">Sent it to the wrong person? A new link makes the old one stop working.</p>
        <div className="flex flex-wrap gap-2">
          <Button size="lg" variant="outline" className="text-sm" disabled={busy} onClick={() => void update(() => makeShareLink(token))}>Replace the link</Button>
          <Button size="lg" variant="destructive" className="text-sm" disabled={busy} onClick={() => void update(removeShareLink)}>Switch it off</Button>
        </div>
      </div>
    </>
  )
}

async function copy(address: string) {
  try {
    await navigator.clipboard.writeText(address)
    toast.success('Link copied')
  } catch {
    toast.error('The link could not be copied. Select it and copy it by hand.')
  }
}

async function send(address: string) {
  try {
    await navigator.share({ title: 'Weekly plan', url: address })
  } catch (error) {
    // Closing the share sheet is not a failure.
    if (!(error instanceof DOMException && error.name === 'AbortError')) await copy(address)
  }
}
