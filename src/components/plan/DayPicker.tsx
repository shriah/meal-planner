'use client'

import { titleCase } from '@/planner/types'
import { Toggle } from '@/components/ui/toggle'
import { ALL_DAYS, type DayOfWeek } from '@/types/plan'

interface DayPickerProps {
  value: DayOfWeek
  onChange: (day: DayOfWeek) => void
  /** Days with a meal that breaks a rule: marked, since a phone shows only one of them. */
  broken: ReadonlySet<DayOfWeek>
}

/** The days of the week side by side, on a phone: the board below shows the one chosen. It stays in reach while scrolling. */
export function DayPicker({ value, onChange, broken }: DayPickerProps) {
  return (
    <div role="group" aria-label="Day" className="sticky top-0 z-20 -mx-4 grid grid-cols-7 gap-1 bg-background px-4 py-2 md:hidden">
      {ALL_DAYS.map((day) => (
        <Toggle
          key={day}
          variant="outline"
          pressed={day === value}
          onPressedChange={() => onChange(day)}
          aria-label={broken.has(day) ? `${titleCase(day)}, rule broken` : titleCase(day)}
          className="relative h-11 min-w-0 px-0 text-sm data-[state=on]:border-primary-strong data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
        >
          {titleCase(day).slice(0, 3)}
          {broken.has(day) && <span aria-hidden className="absolute right-1 top-1 size-2 rounded-full bg-warning-ink" />}
        </Toggle>
      ))}
    </div>
  )
}
