'use client'

import { Lock, Unlock } from 'lucide-react'
import { usePlanStore } from '@/stores/plan-store'
import { cn } from '@/lib/utils'
import type { MealKey } from '@/types/plan'

interface PlanComponentRowProps {
  meal: MealKey
  dishId: number
  name: string
  /** Name of the dish this one is served with, when a pairing brought it. */
  pairedWith?: string
  /** The dish of the meal's first part, shown larger. */
  emphasis?: boolean
  /** Opens the picker to swap this dish; absent on a week that cannot be changed. */
  onPickerOpen?: () => void
}

/** One dish of a meal, with its own lock and swap. A locked dish cannot be swapped. */
export function PlanComponentRow({ meal, dishId, name, pairedWith, emphasis, onPickerOpen }: PlanComponentRowProps) {
  const isLocked = usePlanStore(s => !!s.locks[meal]?.includes(dishId))
  const setLock = usePlanStore(s => s.setLock)
  const swap = isLocked ? undefined : onPickerOpen

  return (
    <div className={cn(
      'flex items-center gap-2 rounded px-2 py-1 min-h-[44px]',
      isLocked ? 'bg-muted' : 'bg-card hover:bg-accent/10'
    )}>
      <button
        onClick={() => setLock(meal, dishId, !isLocked)}
        className="min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0"
        aria-label={isLocked ? `Unlock ${name}` : `Lock ${name}`}
      >
        {isLocked
          ? <Lock className="h-4 w-4 text-primary" />
          : <Unlock className="h-4 w-4 text-muted-foreground" />}
      </button>
      <span
        className={cn(
          'text-sm flex-1',
          isLocked ? 'text-muted-foreground' : 'text-foreground',
          swap && 'cursor-pointer',
          emphasis && 'text-base font-medium',
        )}
        onClick={swap}
        role={swap ? 'button' : undefined}
        tabIndex={swap ? 0 : undefined}
        onKeyDown={swap ? (e) => { if (e.key === 'Enter' || e.key === ' ') swap() } : undefined}
      >
        {name}
        {pairedWith && <PairedNote base={pairedWith} />}
      </span>
    </div>
  )
}

export function PairedNote({ base }: { base: string }) {
  return <span className="ml-1 text-xs font-normal text-muted-foreground">with {base}</span>
}
