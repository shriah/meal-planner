'use client'

import type { ReactNode } from 'react'
import { Lock, Repeat, Unlock, X } from 'lucide-react'
import { usePlanStore } from '@/stores/plan-store'
import { mealName, shortMealName } from '@/services/leftovers'
import { MEAL_SLOTS } from '@/lib/meal-slots'
import { cn } from '@/lib/utils'
import type { MealKey } from '@/types/plan'
import type { MealSlot } from '@/types/preferences'

interface PlanComponentRowProps {
  meal: MealKey
  /** The meal's slot, which gives a locked dish its colour. */
  slot: MealSlot
  dishId: number
  name: string
  /** Name of the dish this one is served with, when a pairing brought it. */
  pairedWith?: string
  /** The dish of the meal's first part, shown larger. */
  emphasis?: boolean
  /** Opens the picker to swap this dish; absent on a week that cannot be changed. */
  onPickerOpen?: () => void
  /** The meal this dish was cooked for, when it is a leftover here. */
  leftoverFrom?: MealKey
  /** The later meals this dish is left over for. */
  againAt?: readonly MealKey[]
  /** Opens the choice of a later meal to have this dish again; absent where there is none, or the week cannot be changed. */
  onHaveAgain?: () => void
}

/**
 * One dish of a meal, with its own lock and swap. A locked dish cannot be swapped. A leftover has Remove in place of the
 * lock: planning again keeps it either way.
 */
export function PlanComponentRow({ meal, slot, dishId, name, pairedWith, emphasis, onPickerOpen, leftoverFrom, againAt = [], onHaveAgain }: PlanComponentRowProps) {
  const isLocked = usePlanStore(s => !!s.locks[meal]?.includes(dishId))
  const setLock = usePlanStore(s => s.setLock)
  const swap = isLocked ? undefined : onPickerOpen

  return (
    <div className={cn('flex flex-col rounded px-2', isLocked ? MEAL_SLOTS[slot].locked : 'hover:bg-card/70')}>
      <span
        className={cn(
          'py-2 text-sm wrap-break-word',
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
      {leftoverFrom && <LeftoverNote>Left over from {shortMealName(leftoverFrom)}</LeftoverNote>}
      {againAt.length > 0 && <LeftoverNote>Again {againAt.map(shortMealName).join(', ')}</LeftoverNote>}
      <div className="-ml-3 flex">
        {leftoverFrom
          ? onPickerOpen && <RemoveLeftover meal={meal} dishId={dishId} name={name} />
          : (
            <button
              onClick={() => setLock(meal, dishId, !isLocked)}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0"
              aria-label={isLocked ? `Unlock ${name}` : `Lock ${name}`}
            >
              {isLocked
                ? <Lock className={cn('h-4 w-4', MEAL_SLOTS[slot].icon)} />
                : <Unlock className="h-4 w-4 text-muted-foreground" />}
            </button>
          )}
        {!leftoverFrom && onHaveAgain && (
          <button type="button" onClick={onHaveAgain} aria-label={`Have ${name} again`} className={SMALL_ACTION}>
            <Repeat className="h-3 w-3" />
            Again
          </button>
        )}
      </div>
    </div>
  )
}

const SMALL_ACTION = 'flex min-h-[44px] items-center gap-1 px-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50'

function RemoveLeftover({ meal, dishId, name }: { meal: MealKey; dishId: number; name: string }) {
  const removeLeftover = usePlanStore(s => s.removeLeftover)
  const isGenerating = usePlanStore(s => s.isGenerating)
  return (
    <button
      type="button" disabled={isGenerating} onClick={() => void removeLeftover(meal, dishId)}
      aria-label={`Remove leftover ${name} from ${mealName(meal)}`} className={cn(SMALL_ACTION, 'pl-3')}
    >
      <X className="h-3 w-3" />
      Remove
    </button>
  )
}

function LeftoverNote({ children }: { children: ReactNode }) {
  return <span className="text-xs text-muted-foreground">{children}</span>
}

export function PairedNote({ base }: { base: string }) {
  return <span className="ml-1 text-xs font-normal text-muted-foreground">with {base}</span>
}
