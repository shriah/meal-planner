'use client'

import Link from 'next/link'
import { AssistantButton } from '@/components/assistant/AssistantButton'
import { SettingsLink } from '@/components/settings/SettingsLink'

export function AppNav() {
  return (
    <nav className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 border-b sm:px-8">
      <Link href="/" className="text-lg font-semibold font-heading">
        Food Planner
      </Link>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:gap-x-4">
        <Link href="/shopping" className="text-sm text-muted-foreground hover:text-foreground">
          Shopping
        </Link>
        <Link href="/library" className="text-sm text-muted-foreground hover:text-foreground">
          Meal Library
        </Link>
        <Link href="/rules" className="text-sm text-muted-foreground hover:text-foreground">
          Rules
        </Link>
        <AssistantButton />
        <SettingsLink />
      </div>
    </nav>
  )
}
