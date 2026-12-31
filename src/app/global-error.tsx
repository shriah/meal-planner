'use client'

import './globals.css'
import { ErrorScreen } from '@/components/ErrorScreen'

/** Replaces the whole document when the layout itself fails, so it brings its own styles and title. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      {/* The app's fonts come from the layout this replaces. */}
      <body style={{ fontFamily: 'system-ui, sans-serif' }}>
        <title>Something went wrong · Food Planner</title>
        <ErrorScreen source="app" error={error} retry={retry} />
      </body>
    </html>
  )
}
