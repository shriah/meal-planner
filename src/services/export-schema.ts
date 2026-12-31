// What the image export accepts. Shared by the plan store, which builds the request, and the route, which checks it.
import { z } from 'zod'
import { ALL_DAYS } from '@/types/plan'

const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner'] as const

export const EXPORT_LIMITS = {
  meals: ALL_DAYS.length * MEAL_SLOTS.length,
  mealChars: 1000,
  weekLabelChars: 100,
  /** A full week at the longest text in a script that takes three bytes a character, with room for the JSON around it. */
  bodyBytes: 100_000,
} as const

export const exportPlanSchema = z.object({
  slots: z.array(z.object({
    day: z.enum(ALL_DAYS),
    meal_slot: z.enum(MEAL_SLOTS),
    /** The meal's dishes by name: "Idli, Sambar". */
    text: z.string().max(EXPORT_LIMITS.mealChars),
  })).min(1).max(EXPORT_LIMITS.meals),
  /** "Week of Mar 17–23, 2026" */
  weekLabel: z.string().max(EXPORT_LIMITS.weekLabelChars),
})

export type ExportPlanPayload = z.infer<typeof exportPlanSchema>

/** Shortens a meal that is too long for the image, so an unusual library still exports. */
export function mealText(names: readonly string[]): string {
  if (names.length === 0) return '—'
  const text = names.join(', ')
  if (text.length <= EXPORT_LIMITS.mealChars) return text
  // A cut through the middle of an emoji would leave half a character behind.
  return `${text.slice(0, EXPORT_LIMITS.mealChars - 1).replace(/[\uD800-\uDBFF]$/, '')}…`
}
