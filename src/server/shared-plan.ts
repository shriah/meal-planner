import { z } from 'zod'
import { mealDishIds } from '@/services/meal-order'
import type { Snapshot } from '@/services/snapshot-format'
import { addWeeks } from '@/services/week-utils'
import { ALL_DAYS, type DayOfWeek, type PlanSlot } from '@/types/plan'
import type { MealSlot } from '@/types/preferences'

// What a share link shows, built from an account's whole planner. This is the only place that decides what leaves it: day,
// meal and dish names of this week and the next, copied one by one. No ids, rules, notes, locks or dishes not planned.

const MEALS: MealSlot[] = ['breakfast', 'lunch', 'dinner']

export interface SharedDish {
  name: string
  /** The meal it was cooked for, when it is eaten again here: "Monday dinner". */
  leftOverFrom?: string
}
export interface SharedMeal {
  meal: MealSlot
  skipped: boolean
  dishes: SharedDish[]
}
export interface SharedWeek {
  weekStart: string
  /** Empty when the week is not planned. */
  days: { day: DayOfWeek; date: string; meals: SharedMeal[] }[]
}
export interface SharedPlan {
  /** The date where the planner lives, YYYY-MM-DD. */
  today: string
  /** When the shown copy was saved, worded for that place. Null: nothing was saved yet. */
  savedAt: string | null
  thisWeek: SharedWeek
  nextWeek: SharedWeek
}

// Only the fields read here.
const dishes = z.array(z.object({ id: z.number(), name: z.string() }))
const parts = z.array(z.object({ id: z.number(), position: z.number() }))
const weeks = z.array(z.object({
  week_start: z.string(),
  slots: z.object({
    slots: z.array(z.object({
      day: z.enum(ALL_DAYS),
      meal_slot: z.enum(['breakfast', 'lunch', 'dinner']),
      parts: z.record(z.coerce.number(), z.array(z.number())),
      skipped: z.literal(true).optional(),
      leftovers: z.record(z.coerce.number(), z.templateLiteral([z.enum(ALL_DAYS), '-', z.enum(['breakfast', 'lunch', 'dinner'])])).optional(),
    })),
  }),
}))

export function weeksToShare(tables: Snapshot['tables'], weekStart: string): Pick<SharedPlan, 'thisWeek' | 'nextWeek'> {
  const names = new Map(dishes.parse(tables.components ?? []).map((dish) => [dish.id, dish.name]))
  const order = parts.parse(tables.parts ?? []).toSorted((a, b) => a.position - b.position)
  const planned = weeks.parse(tables.saved_plans ?? [])

  const week = (start: string): SharedWeek => {
    const slots = planned.find((w) => w.week_start === start)?.slots.slots ?? []
    const days = slots.length === 0 ? [] : ALL_DAYS.map((day, i) => ({
      day,
      date: addDays(start, i),
      meals: MEALS.map((meal) => shareMeal(meal, slots.find((s) => s.day === day && s.meal_slot === meal))),
    }))
    return { weekStart: start, days }
  }
  const shareMeal = (meal: MealSlot, slot: PlanSlot | undefined): SharedMeal => ({
    meal,
    skipped: slot?.skipped === true,
    dishes: !slot || slot.skipped ? [] : mealDishIds(slot, order).flatMap((id) => {
      const name = names.get(id)
      const from = slot.leftovers?.[id]
      return name === undefined ? [] : [{ name, ...(from && { leftOverFrom: mealName(from) }) }]
    }),
  })
  return { thisWeek: week(weekStart), nextWeek: week(addWeeks(weekStart, 1)) }
}

/** "monday-dinner" as "Monday dinner". */
const mealName = (key: string) => key.charAt(0).toUpperCase() + key.slice(1).replace('-', ' ')

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
