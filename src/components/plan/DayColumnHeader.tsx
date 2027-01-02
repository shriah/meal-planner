'use client'

import { Button } from '@/components/ui/button'
import { usePlanStore } from '@/stores/plan-store'
import { titleCase } from '@/planner/types'
import { mealDishIds } from '@/services/meal-order'
import type { DayOfWeek } from '@/types/plan'
import { TodayPill } from './TodayPill'

const shortName = (day: DayOfWeek) => titleCase(day).slice(0, 3)

export function DayColumnHeader({ day, isToday = false }: { day: DayOfWeek; isToday?: boolean }) {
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
    <div className="flex items-center justify-between gap-1 md:flex-col md:py-2">
      <div className="flex items-center gap-2" aria-current={isToday ? 'date' : undefined}>
        <span className="text-base font-semibold max-md:hidden">{shortName(day)}</span>
        <h2 className="text-base font-semibold md:hidden">{titleCase(day)}</h2>
        {isToday && <TodayPill />}
      </div>
      {hasPlan && (
        <Button
          variant="outline"
          size="sm"
          className="h-11 px-3 text-xs md:h-7 md:px-2"
          onClick={() => allLocked ? unlockDay(day) : lockDay(day)}
        >
          {allLocked ? 'Unlock Day' : 'Lock Day'}
        </Button>
      )}
    </div>
  )
}
