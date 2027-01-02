'use client'

import { Fragment, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { usePlanStore } from '@/stores/plan-store'
import { singleParts } from '@/rules'
import { ShareLibraryLookup, useLibraryLookup } from '@/components/library/LibraryLookup'
import { eatenAgainAt } from '@/services/leftovers'
import { useThisWeek, useToday } from '@/lib/this-week'
import { cn } from '@/lib/utils'
import { ALL_DAYS } from '@/types/plan'
import type { DayOfWeek, MealKey } from '@/types/plan'
import type { MealSlot } from '@/types/preferences'
import { DayColumnHeader } from './DayColumnHeader'
import { DayPicker } from './DayPicker'
import { SlotRowLabel } from './SlotRowLabel'
import { MealCell } from './MealCell'
import { PlanActionBar } from './PlanActionBar'
import { PlanProblemsBanner } from './PlanProblemsBanner'
import { HaveAgainSheet } from './HaveAgainSheet'
import { MealPickerSheet } from './MealPickerSheet'
import { WeekNavigator } from './WeekNavigator'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Alert, AlertDescription } from '@/components/ui/alert'

const ALL_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner']

export function PlanBoard() {
  const plan = usePlanStore(s => s.plan)
  const problems = usePlanStore(s => s.problems)
  const paired = usePlanStore(s => s.paired)
  const hydrated = usePlanStore(s => s.hydrated)
  const isGenerating = usePlanStore(s => s.isGenerating)
  const initFromDB = usePlanStore(s => s.initFromDB)
  const generateFresh = usePlanStore(s => s.generateFresh)
  const isReadOnly = usePlanStore(s => s.isReadOnly)
  const currentWeekStart = usePlanStore(s => s.currentWeekStart)
  const droppedLocks = usePlanStore(s => s.droppedLocks)
  const dismissDroppedLocks = usePlanStore(s => s.dismissDroppedLocks)

  // Picker state: which meal and part is being picked for, and the dish being swapped (none: a dish is added).
  const [pickerState, setPickerState] = useState<{
    day: DayOfWeek; slot: MealSlot; part: number; replacing?: number
  } | null>(null)

  // The dish to have again at a later meal, and the meal it is in.
  const [again, setAgain] = useState<{ from: MealKey; dishId: number } | null>(null)

  useEffect(() => { initFromDB() }, [initFromDB])

  // Dishes (for names) and parts (for rows), shared with the picker.
  const lookup = useLibraryLookup()
  const componentsMap = useMemo(() => new Map(lookup.dishes.map(c => [c.id, c])), [lookup.dishes])
  // Parts the stored caps hold to one dish a meal, as the store reads them when a dish is picked.
  const single = useMemo(() => singleParts(lookup.parts, lookup.rules), [lookup.parts, lookup.rules])

  const thisWeek = useThisWeek()

  // A phone shows one day at a time: the one picked in the week on screen, else today, or Monday in any other week.
  const today = useToday()
  const [picked, setPicked] = useState<{ week: string; day: DayOfWeek } | null>(null)
  const shownDay = picked?.week === currentWeekStart ? picked.day : currentWeekStart === thisWeek ? today : ALL_DAYS[0]

  // Until the parts have loaded every dish would land under "Other", so the board waits for them.
  if (!hydrated || !lookup.loaded) {
    return (
      <div className="px-4 py-8 sm:px-8">
        <div className="animate-pulse text-muted-foreground">Loading plan...</div>
      </div>
    )
  }

  const hasPlan = plan !== null && plan.slots.length > 0

  // Nothing can be planned without a part, or without a dish to put in it. A week planned before stays in view.
  const missing = lookup.parts.length === 0 ? 'part' : lookup.dishes.length === 0 && !hasPlan ? 'dish' : undefined
  if (missing) {
    return (
      <div className="px-4 py-8 sm:px-8">
        <h1 className="text-[28px] font-semibold font-heading mb-6">Weekly Plan</h1>
        <div className="flex flex-col items-center justify-center py-12 gap-4">
          <h2 className="text-xl font-semibold">Add a {missing} to start planning</h2>
          <p className="text-sm text-muted-foreground text-center max-w-md">
            The library has no {missing === 'part' ? 'parts' : 'dishes'}, so no meal can be planned. Add {missing === 'part' ? 'a part' : 'some'} in the library, then come back.
          </p>
          <Button asChild size="lg">
            <Link href="/library">Go to the library</Link>
          </Button>
        </div>
      </div>
    )
  }

  const isPastWeek = isReadOnly
  const isFutureWeek = !isReadOnly && currentWeekStart > thisWeek

  return (
    <ShareLibraryLookup value={lookup}>
      <div className="px-4 py-8 sm:px-8">
        <WeekNavigator />
        <Separator className="mb-4" />

        <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <h1 className="text-[28px] font-semibold font-heading">Weekly Plan</h1>
          <PlanActionBar />
        </div>

        <PlanProblemsBanner />

        {droppedLocks > 0 && !isReadOnly && (
          <Alert variant="warning" className="mb-4" role="status">
            <AlertDescription className="flex items-start justify-between gap-2">
              <span>
                {droppedLocks === 1 ? '1 locked dish was' : `${droppedLocks} locked dishes were`} unlocked: the dish is gone, or no
                longer fits its meal.
              </span>
              <button type="button" onClick={dismissDroppedLocks} aria-label="Dismiss lock notice" className="shrink-0">
                <X className="h-4 w-4" />
              </button>
            </AlertDescription>
          </Alert>
        )}

        {isPastWeek && (
          <Alert variant="info" className="mb-4" role="status">
            <AlertDescription>This is a past week — the plan is read-only.</AlertDescription>
          </Alert>
        )}

        {!hasPlan ? (
          <>
            {isFutureWeek ? (
              <div className="flex flex-col items-center justify-center py-12 gap-4">
                <h2 className="text-xl font-semibold">No plan yet for this week</h2>
                <p className="text-sm text-muted-foreground text-center max-w-md">
                  This week hasn&apos;t been planned yet. Generate a fresh plan to get started.
                </p>
                <Button onClick={generateFresh} disabled={isGenerating} size="lg">
                  {isGenerating ? 'Generating...' : 'Generate Plan for This Week'}
                </Button>
              </div>
            ) : isPastWeek ? (
              <div className="flex flex-col items-center justify-center py-12 gap-4">
                <h2 className="text-xl font-semibold text-muted-foreground">No plan was saved for this week</h2>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-12 gap-4">
                <h2 className="text-xl font-semibold">No plan yet</h2>
                <p className="text-sm text-muted-foreground text-center max-w-md">
                  Generate your first weekly meal plan. Locked slots will stay across regenerations.
                </p>
                <Button onClick={generateFresh} disabled={isGenerating} size="lg">
                  {isGenerating ? 'Generating...' : 'Generate Plan'}
                </Button>
              </div>
            )}
          </>
        ) : (
          <>
            <DayPicker
              value={shownDay}
              onChange={day => setPicked({ week: currentWeekStart, day })}
              broken={new Set(problems.flatMap(p => (p.level === 'hard' && p.day ? [p.day] : [])))}
            />
            <div className="mt-4 md:overflow-x-auto">
              {/* One column for the day shown on a phone. Wider, as wide as its columns: a box narrower than them would take
                  the meal names away with it when scrolled. */}
              <div className="grid grid-cols-1 gap-2 md:min-w-[976px] md:grid-cols-[80px_repeat(7,minmax(120px,1fr))]">
                {/* Header row: empty corner + 7 day headers */}
                <div className="sticky left-0 z-10 bg-background max-md:hidden" /> {/* empty corner */}
                {ALL_DAYS.map(day => (
                  <div key={day} className={cn(day !== shownDay && 'max-md:hidden')}>
                    <DayColumnHeader day={day} isToday={currentWeekStart === thisWeek && day === today} />
                  </div>
                ))}

                {/* 3 slot rows */}
                {ALL_SLOTS.map(slot => (
                  <Fragment key={slot}>
                    <SlotRowLabel slot={slot} />
                    {ALL_DAYS.map(day => {
                      const planSlot = plan.slots.find(
                        s => s.day === day && s.meal_slot === slot
                      )
                      return (
                        <div key={`${day}-${slot}`} className={cn('grid min-w-0', day !== shownDay && 'max-md:hidden')}>
                          <MealCell
                            day={day}
                            slot={slot}
                            planSlot={planSlot}
                            parts={lookup.parts}
                            componentsMap={componentsMap}
                            problems={problems.filter(p => p.level === 'hard' && p.day === day && p.meal === slot)}
                            paired={paired.filter(p => p.day === day && p.meal === slot)}
                            onPickerOpen={isReadOnly ? undefined : (part, replacing) => setPickerState({ day, slot, part, replacing })}
                            onHaveAgain={isReadOnly ? undefined : dishId => setAgain({ from: `${day}-${slot}`, dishId })}
                            againAt={dishId => eatenAgainAt(plan, `${day}-${slot}`, dishId)}
                            single={single}
                            skipRule={lookup.rules.find(r => r.id === planSlot?.skippedBy)?.name}
                          />
                        </div>
                      )
                    })}
                  </Fragment>
                ))}
              </div>
            </div>
          </>
        )}

        {!isReadOnly && again && <HaveAgainSheet from={again.from} dishId={again.dishId} onClose={() => setAgain(null)} />}

        {!isReadOnly && pickerState && (
          <MealPickerSheet
            open={pickerState !== null}
            onOpenChange={(open) => { if (!open) setPickerState(null) }}
            day={pickerState.day}
            slot={pickerState.slot}
            part={pickerState.part}
            replacing={pickerState.replacing}
          />
        )}
      </div>
    </ShareLibraryLookup>
  )
}
