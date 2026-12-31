'use client'

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useLibraryLookup } from '@/components/library/LibraryLookup'
import { singleParts } from '@/rules'
import { laterMeals, mealName, type LaterMeal } from '@/services/leftovers'
import { usePlanStore } from '@/stores/plan-store'
import type { MealKey } from '@/types/plan'

interface HaveAgainSheetProps {
  /** The meal the dish is in. */
  from: MealKey
  dishId: number
  onClose: () => void
}

/** Chooses the later meal of the week to have a dish again at, the nearest first, each saying what would change there. */
export function HaveAgainSheet({ from, dishId, onClose }: HaveAgainSheetProps) {
  const plan = usePlanStore(s => s.plan)
  const locks = usePlanStore(s => s.locks)
  const isGenerating = usePlanStore(s => s.isGenerating)
  const haveAgain = usePlanStore(s => s.haveAgain)
  const { dishes, parts, rules } = useLibraryLookup()
  const nameOf = (id: number) => dishes.find(d => d.id === id)?.name ?? 'Removed dish'
  const part = dishes.find(d => d.id === dishId)?.part_id
  if (!plan || part === undefined) return null
  const meals = laterMeals(plan, locks, from, dishId, part, part === parts[0]?.id || singleParts(parts, rules).has(part))

  const note = ({ blocked, replaces, planned }: LaterMeal): string | undefined => {
    if (blocked) return blocked.why === 'locked' ? `${nameOf(blocked.dish)} is locked` : blocked.why === 'skipped' ? 'Skipped' : 'Already left over here'
    if (planned) return 'Already planned, becomes a leftover'
    return replaces === undefined ? undefined : `In place of ${nameOf(replaces)}`
  }

  return (
    <Sheet open onOpenChange={open => { if (!open) onClose() }}>
      <SheetContent side="bottom" className="flex max-h-[70vh] flex-col">
        <SheetHeader>
          <SheetTitle>Have {nameOf(dishId)} again</SheetTitle>
          <SheetDescription>Cooked once, for {mealName(from)}. Pick the meal to eat the leftovers at.</SheetDescription>
        </SheetHeader>
        <ul className="flex-1 overflow-y-auto px-4 pb-4">
          {meals.map(meal => (
            <li key={meal.key}>
              <button
                type="button"
                disabled={!!meal.blocked || isGenerating}
                onClick={() => { void haveAgain(from, dishId, meal.key); onClose() }}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-accent/10 disabled:opacity-60 disabled:hover:bg-transparent"
              >
                <span className="font-medium">{mealName(meal.key)}</span>
                <span className="text-right text-xs text-muted-foreground">{note(meal)}</span>
              </button>
            </li>
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  )
}
