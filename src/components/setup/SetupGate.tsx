'use client'

import { useEffect, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useSetupState } from './useSetup'

/** Sends a library just created to guided setup first. Any other library sees the page. */
export function SetupGate({ children }: { children: ReactNode }) {
  const router = useRouter()
  const state = useSetupState()
  const pending = state?.setup === 'pending'
  useEffect(() => {
    if (pending) router.replace('/setup')
  }, [pending, router])
  return state && !pending ? <>{children}</> : null
}
