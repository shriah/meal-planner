'use client'

import Link from 'next/link'
import { useAssistantOn } from '@/assistant/setting'
import { AssistantButton } from '@/components/assistant/AssistantButton'
import { SyncIndicator } from '@/components/account/SyncIndicator'
import { SettingsLink } from '@/components/settings/SettingsLink'

export function AppNav() {
  const assistantOn = useAssistantOn()

  return (
    <nav className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 border-b sm:gap-x-4 sm:px-8">
      <Link href="/" className="whitespace-nowrap text-base font-semibold font-heading sm:text-lg">
        Food Planner
      </Link>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:gap-x-4">
        <Link href="/shopping" className="text-sm text-muted-foreground hover:text-foreground">
          Shopping
        </Link>
        <Link href="/library" className="text-sm text-muted-foreground hover:text-foreground">
          {/* A phone's nav has room for one word, so everything fits beside the app's name. */}
          <span className="sr-only sm:not-sr-only">Meal </span>Library
        </Link>
        <Link href="/rules" className="text-sm text-muted-foreground hover:text-foreground">
          Rules
        </Link>
        {assistantOn && <AssistantButton />}
        <SyncIndicator />
        <SettingsLink />
      </div>
    </nav>
  )
}
