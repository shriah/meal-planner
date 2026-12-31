'use client'

import './globals.css'
import { ErrorScreen } from '@/components/ErrorScreen'

/** Replaces the whole document when the layout itself fails, so it brings its own styles and title. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>Something went wrong · Food Planner</title>
        <ErrorScreen source="app" error={error} retry={retry} />
      </body>
    </html>
  )
}
