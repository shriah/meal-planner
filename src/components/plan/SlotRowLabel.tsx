'use client'

import { MEAL_SLOTS } from '@/lib/meal-slots'
import { cn } from '@/lib/utils'
import type { MealSlot } from '@/types/preferences'

export function SlotRowLabel({ slot }: { slot: MealSlot }) {
  const { label, pill } = MEAL_SLOTS[slot]
  return (
    <div className="flex items-center bg-background pt-3 md:sticky md:left-0 md:z-10 md:justify-center md:py-4">
      <span className={cn('rounded-full px-2 py-1 text-xs font-semibold', pill)}>{label}</span>
    </div>
  )
}
