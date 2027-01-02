import type { MealSlot } from '@/types/preferences'

interface MealSlotStyle {
  label: string
  /** The meal's card. */
  card: string
  /** The outline alone, for a meal with nothing planned. */
  line: string
  /** A locked dish, on the meal's card. */
  locked: string
  /** An icon that stands out on the card. */
  icon: string
  /** The meal's name, wherever it is shown as a label. */
  pill: string
}

/** What each meal is called and how it is coloured, everywhere it is shown. Classes are whole words, as Tailwind looks for them. */
export const MEAL_SLOTS: Record<MealSlot, MealSlotStyle> = {
  breakfast: {
    label: 'Breakfast',
    card: 'border-breakfast-line bg-breakfast',
    line: 'border-breakfast-line',
    locked: 'bg-breakfast-strong',
    icon: 'text-breakfast-ink',
    pill: 'bg-breakfast-strong text-breakfast-ink',
  },
  lunch: {
    label: 'Lunch',
    card: 'border-lunch-line bg-lunch',
    line: 'border-lunch-line',
    locked: 'bg-lunch-strong',
    icon: 'text-lunch-ink',
    pill: 'bg-lunch-strong text-lunch-ink',
  },
  dinner: {
    label: 'Dinner',
    card: 'border-dinner-line bg-dinner',
    line: 'border-dinner-line',
    locked: 'bg-dinner-strong',
    icon: 'text-dinner-ink',
    pill: 'bg-dinner-strong text-dinner-ink',
  },
}
