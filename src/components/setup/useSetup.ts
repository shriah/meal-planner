'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { getSetupState, isSetupPending, saveSetup, skipSetup, trySetup, type SetupState, type SetupTrial } from '@/services/setup-db'
import { getISOWeekStart } from '@/services/week-utils'
import type { Answers, SetupLibrary } from '@/setup/questions'
import type { SetupRule } from '@/setup/rules'
import { usePlanStore } from '@/stores/plan-store'

/** The stored state of guided setup; undefined until it has loaded. */
export function useSetupState(): SetupState | undefined {
  return useLiveQuery(getSetupState)
}

/** Plans a trial week with the rules setup would make, writing nothing. Undefined while it runs. */
export function useSetupTrial(wanted: readonly SetupRule[], skipped: ReadonlySet<string>, cuisines: readonly string[]): SetupTrial | 'failed' | undefined {
  const key = JSON.stringify([wanted, [...skipped], cuisines])
  const [done, setDone] = useState<{ key: string; trial: SetupTrial | 'failed' }>()
  useEffect(() => {
    let cancelled = false
    const [rules, steps, ids] = JSON.parse(key) as [SetupRule[], string[], string[]]
    trySetup(rules, new Set(steps), ids)
      .catch(() => 'failed' as const)
      .then((trial) => { if (!cancelled) setDone({ key, trial }) })
    return () => { cancelled = true }
  }, [key])
  return done?.key === key ? done.trial : undefined
}

/** Whether setup is waiting to be answered or turned down; undefined until known. */
export function useSetupPending(): boolean | undefined {
  return useLiveQuery(isSetupPending)
}

interface Finished {
  /** The library the answers are about, with the dishes of `cuisines`. */
  library: SetupLibrary
  answers: Answers
  skipped: ReadonlySet<string>
  cuisines: readonly string[]
}

/** Leaving setup: saving its answers, with or without planning this week, or turning it down. */
export function useFinishSetup() {
  const router = useRouter()
  const [busy, setBusy] = useState<'plan' | 'save' | 'leave' | null>(null)

  /** Whether it was saved. */
  async function save({ library, answers, skipped, cuisines }: Finished, andPlan: boolean): Promise<boolean> {
    setBusy(andPlan ? 'plan' : 'save')
    try {
      await saveSetup(library, answers, skipped, cuisines)
      if (andPlan) {
        // This week, whichever week the board showed last. Its locked dishes stay.
        await usePlanStore.getState().navigateToWeek(getISOWeekStart(new Date()))
        const { plan, regenerate, generateFresh } = usePlanStore.getState()
        await (plan ? regenerate() : generateFresh())
      }
      router.push(andPlan ? '/' : library.dishes.length === 0 ? '/library' : '/rules')
      return true
    } catch {
      toast.error('Your answers could not be saved. Try again.')
      setBusy(null)
      return false
    }
  }

  async function leave({ firstRun, cuisines, answers }: Pick<Finished, 'cuisines' | 'answers'> & { firstRun: boolean }): Promise<boolean> {
    setBusy('leave')
    try {
      const { vegetarian } = await skipSetup(cuisines, answers)
      if (vegetarian) toast.success('Setup skipped. Meat, fish and egg are left out until you switch off that rule on the Rules page.')
      router.push(firstRun ? '/' : '/rules')
      return true
    } catch {
      toast.error('Setup could not be skipped. Try again.')
      setBusy(null)
      return false
    }
  }

  return { busy, save, leave }
}
