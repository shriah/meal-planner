'use client'

import type { MealSlot } from '@/types/preferences'

const SLOT_LABELS: Record<MealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
}

export function SlotRowLabel({ slot }: { slot: MealSlot }) {
  return (
    <div className="flex items-center bg-background pt-3 text-sm font-semibold md:sticky md:left-0 md:z-10 md:justify-center md:px-2 md:py-4">
      {SLOT_LABELS[slot]}
    </div>
  )
}
