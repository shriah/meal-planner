'use client'

import { Button } from '@/components/ui/button'
import { usePlanStore } from '@/stores/plan-store'
import { mealDishIds } from '@/services/meal-order'
import type { DayOfWeek } from '@/types/plan'

const DAY_LABELS: Record<DayOfWeek, string> = {
  monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed', thursday: 'Thu',
  friday: 'Fri', saturday: 'Sat', sunday: 'Sun',
}

export function DayColumnHeader({ day }: { day: DayOfWeek }) {
  const lockDay = usePlanStore(s => s.lockDay)
  const unlockDay = usePlanStore(s => s.unlockDay)
  const hasPlan = usePlanStore(s => s.plan !== null)
  // Every dish of the day is locked (the dishes Lock Day locks: leftovers have no lock), and the day holds at least one.
  const allLocked = usePlanStore(s => {
    const meals = s.plan?.slots.filter(m => m.day === day) ?? []
    const pairs = meals.flatMap(m => mealDishIds(m, []).filter(id => m.leftovers?.[id] === undefined).map(id => [`${m.day}-${m.meal_slot}` as const, id] as const))
    return pairs.length > 0 && pairs.every(([key, id]) => s.locks[key]?.includes(id))
  })

  return (
    <div className="flex flex-col items-center gap-1 py-2">
      <span className="text-base font-semibold">{DAY_LABELS[day]}</span>
      {hasPlan && (
        <Button
          variant="outline"
          size="sm"
          className="text-xs h-7 px-2"
          onClick={() => allLocked ? unlockDay(day) : lockDay(day)}
        >
          {allLocked ? 'Unlock Day' : 'Lock Day'}
        </Button>
      )}
    </div>
  )
}
