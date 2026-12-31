'use client'

import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { reportError } from '@/lib/report-error'
import { ProblemScreen } from './ProblemScreen'

/** Shown in place of a page (`page`) or the whole app (`app`) that failed, and reports the failure. */
export function ErrorScreen({ source, error, retry }: { source: 'page' | 'app'; error: unknown; retry: () => void }) {
  useEffect(() => reportError(source, error), [source, error])

  return (
    <ProblemScreen
      title="Something went wrong"
      actions={
        <>
          <Button type="button" size="lg" onClick={() => retry()}>Try again</Button>
          <Button type="button" size="lg" variant="outline" onClick={() => window.location.reload()}>Reload</Button>
          {/* A full load, not a client navigation, so nothing of the failed page is kept. */}
          <Button type="button" size="lg" variant="outline" onClick={() => window.location.assign('/')}>Go to the plan</Button>
        </>
      }
    >
      <p>This page could not be shown. Your dishes, rules and plans were not deleted.</p>
      <p>Try again. If it keeps happening, close the app’s other tabs and reload.</p>
    </ProblemScreen>
  )
}
