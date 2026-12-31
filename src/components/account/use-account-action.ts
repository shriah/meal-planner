import { useState } from 'react'
import { SignedOut, Unreachable, Refused } from '@/services/account-api'

/** Runs one request to the account at a time, and holds what to tell the person when it fails. */
export function useAccountAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (cause) {
      setError(messageOf(cause))
    } finally {
      setBusy(false)
    }
  }

  return { busy, error, run }
}

function messageOf(cause: unknown): string {
  if (cause instanceof Refused) return cause.message
  if (cause instanceof Unreachable) return 'Your account cannot be reached. Check the connection and try again.'
  if (cause instanceof SignedOut) return 'You are signed out. Sign in again first.'
  return 'That did not work. Reload the page and try again.'
}
