'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { databaseProblem, openDatabase, watchDatabase, type DatabaseProblem } from '@/db/open'
import { reportError } from '@/lib/report-error'
import { ProblemScreen } from './ProblemScreen'

/** Pages that show without the database, so they work when it cannot be opened and are in the page sent by the server. */
const PAGES_WITHOUT_DATABASE = ['/privacy']

const MESSAGES: Record<DatabaseProblem, { title: string; text: string[] }> = {
  unavailable: {
    title: 'This browser is not letting the app store anything',
    text: [
      'Food Planner keeps your dishes, rules and plans in this browser. Storage is switched off for this site, or this is a private window that does not allow it.',
      'Open the app in a normal window, or allow this site to store data in the browser’s settings, then reload.',
    ],
  },
  full: {
    title: 'There is no storage space left',
    text: [
      'The browser has no room to open your planner. Free some space on this device, then reload.',
      'Leave this site’s own data alone: your dishes, rules and plans are in it.',
    ],
  },
  blocked: {
    title: 'Close the other Food Planner tabs',
    text: ['The app has been updated, and an older tab is still using your data. This page carries on by itself once the other tabs are closed.'],
  },
  outdated: {
    title: 'Food Planner has been updated',
    text: [
      'This page is from before the update. Reload it to use the new version. Your dishes, rules and plans are kept.',
      'If this message stays, close the app’s other tabs and reload again.',
    ],
  },
  unknown: {
    title: 'Your planner could not be opened',
    text: [
      'The browser could not open the app’s stored data. Nothing was deleted.',
      'Close the app’s other tabs, then reload. If that does not help, restart the browser.',
    ],
  },
}

/** Opens the database before anything reads it, and says what is wrong when it cannot be opened. */
export function DatabaseGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<'opening' | 'ready' | DatabaseProblem>('opening')
  const pathname = usePathname()

  useEffect(() => {
    const stop = watchDatabase(setState)
    openDatabase().then(
      () => setState((now) => (now === 'outdated' ? now : 'ready')),
      (error: unknown) => {
        const problem = databaseProblem(error)
        // Letting go of the database for a newer tab makes this fail too; the reason stays the newer tab.
        setState((now) => (now === 'outdated' ? now : problem))
        if (problem !== 'outdated') reportError('database', error)
      },
    )
    return stop
  }, [])

  if (state === 'ready' || PAGES_WITHOUT_DATABASE.includes(pathname)) return <>{children}</>
  // Usually too short to see, so the text only appears after a moment.
  if (state === 'opening') {
    return <p role="status" className="animate-in fade-in fill-mode-both delay-500 px-4 py-8 text-sm text-muted-foreground sm:px-8">Opening your planner…</p>
  }
  const { title, text } = MESSAGES[state]
  return (
    <ProblemScreen
      title={title}
      actions={state === 'blocked' ? undefined : <Button type="button" size="lg" onClick={() => window.location.reload()}>Reload</Button>}
    >
      {text.map((line) => <p key={line}>{line}</p>)}
    </ProblemScreen>
  )
}
