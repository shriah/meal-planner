'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { SyncNotice } from '@/components/account/SyncNotice'
import { DatabaseGate } from '@/components/DatabaseGate'
import { AppNav } from '@/components/plan/AppNav'
import { ReloadAfterRestore } from '@/components/settings/ReloadAfterRestore'

/**
 * What stands around every page. A shared plan is for someone who may never use the app, so it gets no menu, and the
 * database is not opened: that would create a library in their browser.
 */
export function AppFrame({ children }: { children: React.ReactNode }) {
  const shared = usePathname().startsWith('/share/')
  const main = <main className="flex-1">{children}</main>
  return (
    <>
      {shared ? main : (
        <>
          <DatabaseGate>
            <AppNav />
            <SyncNotice />
            {main}
          </DatabaseGate>
          <ReloadAfterRestore />
        </>
      )}
      <footer className="mt-auto border-t px-4 py-4 text-xs text-muted-foreground flex gap-4 sm:px-8">
        {!shared && <Link href="/settings" className="hover:text-foreground">Settings</Link>}
        <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
      </footer>
    </>
  )
}
