'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useAssistantOn } from '@/assistant/setting'
import { AssistantButton } from '@/components/assistant/AssistantButton'
import { SyncIndicator } from '@/components/account/SyncIndicator'
import { SettingsLink } from '@/components/settings/SettingsLink'

export function AppNav() {
  const assistantOn = useAssistantOn()

  return (
    <nav className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 border-b bg-card sm:gap-x-4 sm:px-8">
      <Link href="/" className="whitespace-nowrap text-base font-semibold font-heading sm:text-lg">
        Food Planner
      </Link>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:gap-x-2">
        <NavLink href="/shopping">
          Shopping
        </NavLink>
        <NavLink href="/library">
          {/* A phone's nav has room for one word, so everything fits beside the app's name. */}
          <span className="sr-only sm:not-sr-only">Meal </span>Library
        </NavLink>
        <NavLink href="/rules">
          Rules
        </NavLink>
        {assistantOn && <AssistantButton />}
        <SyncIndicator />
        <SettingsLink />
      </div>
    </nav>
  )
}

/** A page of the app, marked while it or a page under it is open. */
function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname()
  const isCurrent = pathname === href || pathname?.startsWith(`${href}/`)
  return (
    <Link
      href={href}
      aria-current={isCurrent ? 'page' : undefined}
      // A phone has no room for the padding, so there the colour of the word alone marks it.
      className="rounded-md py-1 text-sm text-muted-foreground hover:text-foreground aria-[current=page]:font-medium aria-[current=page]:text-primary-strong sm:px-2 sm:aria-[current=page]:bg-accent"
    >
      {children}
    </Link>
  )
}
