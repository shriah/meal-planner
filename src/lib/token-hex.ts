import type { MealSlot } from '@/types/preferences'

/**
 * Tokens of `globals.css` as plain hex, for the places that cannot read a CSS variable: the exported picture, the browser's
 * own bars and the installed app's start screen. `design-tokens.test.ts` keeps each the same as its token.
 */
export const TOKEN_HEX = {
  background: '#fbf9f2',
  card: '#ffffff',
  foreground: '#0c0c09',
  'muted-foreground': '#64614e',
  border: '#dfddd2',
  breakfast: '#fff7d8',
  'breakfast-ink': '#71440c',
  lunch: '#e8fceb',
  'lunch-ink': '#1e582f',
  dinner: '#eef4ff',
  'dinner-ink': '#2a4a88',
} as const satisfies Record<string, string> & Record<MealSlot | `${MealSlot}-ink`, string>
