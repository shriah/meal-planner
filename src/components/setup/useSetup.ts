'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { getSetupState, saveSetup, skipSetup, trySetup, type SetupState, type SetupTrial } from '@/services/setup-db'
import { getISOWeekStart } from '@/services/week-utils'
import type { Answers, SetupLibrary } from '@/setup/questions'
import type { SetupRule } from '@/setup/rules'
import { usePlanStore } from '@/stores/plan-store'

/** The stored state of guided setup; undefined until it has loaded. */
export function useSetupState(): SetupState | undefined {
  return useLiveQuery(getSetupState)
}

/** Plans a trial week with the rules setup would make, writing nothing. Undefined while it runs. */
export function useSetupTrial(wanted: readonly SetupRule[], skipped: ReadonlySet<string>): SetupTrial | 'failed' | undefined {
  const key = JSON.stringify([wanted, [...skipped]])
  const [done, setDone] = useState<{ key: string; trial: SetupTrial | 'failed' }>()
  useEffect(() => {
    let cancelled = false
    const [rules, steps] = JSON.parse(key) as [SetupRule[], string[]]
    trySetup(rules, new Set(steps))
      .catch(() => 'failed' as const)
      .then((trial) => { if (!cancelled) setDone({ key, trial }) })
    return () => { cancelled = true }
  }, [key])
  return done?.key === key ? done.trial : undefined
}

/** Leaving setup: saving its answers, with or without planning this week, or turning it down. */
export function useFinishSetup() {
  const router = useRouter()
  const [busy, setBusy] = useState<'plan' | 'save' | null>(null)

  async function save(lib: SetupLibrary, answers: Answers, skipped: ReadonlySet<string>, andPlan: boolean) {
    setBusy(andPlan ? 'plan' : 'save')
    try {
      await saveSetup(lib, answers, skipped)
      if (andPlan) {
        // This week, whichever week the board showed last. Its locked dishes stay.
        await usePlanStore.getState().navigateToWeek(getISOWeekStart(new Date()))
        const { plan, regenerate, generateFresh } = usePlanStore.getState()
        await (plan ? regenerate() : generateFresh())
      }
      router.push(andPlan ? '/' : '/rules')
    } catch {
      toast.error('Your answers could not be saved. Try again.')
      setBusy(null)
    }
  }

  async function leave(to: '/' | '/rules') {
    await skipSetup()
    router.push(to)
  }

  return { busy, save, leave }
}
