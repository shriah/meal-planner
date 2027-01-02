'use client'

import { useState } from 'react'
import { AlertTriangle, Ban, Plus } from 'lucide-react'
import { PlanComponentRow, PairedNote } from './PlanComponentRow'
import { Button } from '@/components/ui/button'
import { MEAL_SLOTS } from '@/lib/meal-slots'
import { cn } from '@/lib/utils'
import { usePlanStore } from '@/stores/plan-store'
import { isLastMeal, mealName } from '@/services/leftovers'
import { mealRows } from '@/services/meal-order'
import type { PlanSlot, DayOfWeek, MealKey } from '@/types/plan'
import type { PlanProblem, PairedSide } from '@/services/plan-generation'
import type { MealSlot } from '@/types/preferences'
import type { ComponentRecord } from '@/types/component'
import type { PartRecord } from '@/types/part'

interface MealCellProps {
  day: DayOfWeek
  slot: MealSlot
  planSlot: PlanSlot | undefined
  /** The meal's parts, in meal order: one row each. */
  parts: readonly Pick<PartRecord, 'id' | 'name'>[]
  componentsMap: Map<number, ComponentRecord>
  /** Hard problems located in this meal. */
  problems: PlanProblem[]
  /** Sides in this meal that a pairing brought. */
  paired?: PairedSide[]
  /** Opens the picker for a part, to swap `replacing` or (without it) to add a dish. Absent on a week that cannot change. */
  onPickerOpen?: (part: number, replacing?: number) => void
  /** Opens the choice of a later meal to have a dish of this one again. Absent on a week that cannot change. */
  onHaveAgain?: (dishId: number) => void
  /** The later meals a dish of this meal is left over for. */
  againAt?: (dishId: number) => MealKey[]
  /** Parts after the first that the stored rules cap at one dish a meal (`singleParts`): swapped, not added to. */
  single?: ReadonlySet<number>
  /** Name of the rule that skips this meal, when one does. */
  skipRule?: string
}

const EMPTY = '—'

export function MealCell({ day, slot, planSlot, parts, componentsMap, problems, paired = [], onPickerOpen, onHaveAgain, againAt, single, skipRule }: MealCellProps) {
  const hasProblem = problems.length > 0
  const [showProblems, setShowProblems] = useState(false)

  if (!planSlot) {
    return (
      <div className={cn('rounded-md border p-4 flex items-center justify-center text-muted-foreground text-sm', MEAL_SLOTS[slot].line)}>
        {EMPTY}
      </div>
    )
  }

  if (planSlot.skipped) return <SkippedMeal meal={`${day}-${slot}`} slot={slot} rule={skipRule} canPlan={!!onPickerOpen} />

  const meal: MealKey = `${day}-${slot}`
  const nameOf = (id: number) => componentsMap.get(id)?.name ?? 'Removed dish'
  const pairedWith = (id: number) => {
    const by = paired.find(p => p.component === id)?.by
    return by === undefined ? undefined : componentsMap.get(by)?.name
  }
  const { rows, other } = mealRows(planSlot, parts)

  return (
    <div className={cn(
      'rounded-md border p-2 flex flex-col gap-1',
      MEAL_SLOTS[slot].card,
      hasProblem && 'border-2 border-warning-line'
    )}>
      {hasProblem && (
        <div className="mb-1 text-warning-ink">
          <button
            type="button"
            aria-expanded={showProblems}
            onClick={() => setShowProblems(open => !open)}
            className="flex items-center gap-1 text-xs"
          >
            <AlertTriangle className="h-3 w-3" />
            <span>Rule broken</span>
          </button>
          {showProblems && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-foreground">
              {problems.map((p, i) => <li key={i}>{p.reason}</li>)}
            </ul>
          )}
        </div>
      )}
      {rows.map(({ part, ids }, i) => {
        const name = parts[i].name
        // The first part, and a part capped at one dish, hold one dish: a dish there is swapped, not added to.
        const canAdd = onPickerOpen && !((i === 0 || single?.has(part)) && ids.length > 0)
        return (
          <div key={part} role="group" aria-label={name}>
            <div className="flex items-center justify-between gap-1 px-2">
              <span className="text-xs text-muted-foreground">{name}</span>
              {canAdd && (
                <button
                  type="button"
                  onClick={() => onPickerOpen(part)}
                  aria-label={`Add ${name}`}
                  className="flex items-center gap-0.5 rounded px-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Plus className="h-3 w-3" />
                  Add
                </button>
              )}
            </div>
            {ids.length === 0
              ? <div className="px-2 py-1 text-sm text-muted-foreground">{EMPTY}</div>
              : ids.map(id => (
                  <PlanComponentRow
                    key={id}
                    meal={meal}
                    slot={slot}
                    dishId={id}
                    name={nameOf(id)}
                    pairedWith={pairedWith(id)}
                    emphasis={i === 0}
                    onPickerOpen={onPickerOpen && (() => onPickerOpen(part, id))}
                    leftoverFrom={planSlot.leftovers?.[id]}
                    againAt={againAt?.(id)}
                    onHaveAgain={onHaveAgain && componentsMap.has(id) && !isLastMeal(meal) ? () => onHaveAgain(id) : undefined}
                  />
                ))}
          </div>
        )
      })}
      {other.length > 0 && (
        // Dishes stored under a part deleted since: shown as stored, with no lock, swap or add.
        <div role="group" aria-label="Other">
          <span className="px-2 text-xs text-muted-foreground">Other</span>
          {other.map(id => {
            const by = pairedWith(id)
            return (
              <div key={id} className="px-2 py-1 text-sm">
                {nameOf(id)}
                {by && <PairedNote base={by} />}
              </div>
            )
          })}
        </div>
      )}
      {onPickerOpen && <SkipButton meal={meal} />}
    </div>
  )
}

function SkipButton({ meal }: { meal: MealKey }) {
  const skipMeal = usePlanStore(s => s.skipMeal)
  const isGenerating = usePlanStore(s => s.isGenerating)
  return (
    <Button
      variant="ghost" size="sm" disabled={isGenerating} onClick={() => void skipMeal(meal)} aria-label={`Skip ${mealName(meal)}`}
      className="mt-auto h-8 self-start px-2 text-xs font-normal text-muted-foreground"
    >
      <Ban className="h-3 w-3" />
      Skip meal
    </Button>
  )
}

/** A meal nothing is planned for, by hand or by the rule named. */
function SkippedMeal({ meal, slot, rule, canPlan }: { meal: MealKey; slot: MealSlot; rule?: string; canPlan: boolean }) {
  const planMeal = usePlanStore(s => s.planMeal)
  const isGenerating = usePlanStore(s => s.isGenerating)
  const [planning, setPlanning] = useState(false)
  async function plan() {
    setPlanning(true)
    await planMeal(meal)
    setPlanning(false)
  }
  return (
    <div className={cn('flex flex-col items-center justify-center gap-1 rounded-md border border-dashed p-3 text-center', MEAL_SLOTS[slot].line)}>
      <span className="text-sm text-muted-foreground">Skipped</span>
      {rule && <span className="text-xs text-muted-foreground">{rule}</span>}
      {canPlan && (
        <Button
          variant="ghost" size="sm" disabled={planning || isGenerating} onClick={() => void plan()} aria-label={`Plan ${mealName(meal)}`}
          className="h-8 px-2 text-xs"
        >
          {planning ? 'Planning…' : 'Plan this meal'}
        </Button>
      )}
    </div>
  )
}
