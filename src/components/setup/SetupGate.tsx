'use client'

import { useEffect, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useSetupPending } from './useSetup'

/** Sends somebody new to guided setup first, which makes their library. Everybody else sees the page. */
export function SetupGate({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pending = useSetupPending()
  useEffect(() => {
    if (pending) router.replace('/setup')
  }, [pending, router])
  return pending === false ? <>{children}</> : null
}
