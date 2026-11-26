'use client'

import { useState, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { TagFilter } from '@/components/ui/TagFilter'
import { getComponentsByPart } from '@/services/food-db'
import { getParts } from '@/services/parts-db'
import { filterComponents } from '@/lib/filter-components'
import { usePlanStore } from '@/stores/plan-store'
import { loadPlanningInput } from '@/services/planning'
import { slotConflicts, type PlanProblem } from '@/services/plan-generation'
import { toPartPlan, withPartEmptied } from '@/services/legacy-slots'
import { legacyPartIds } from '@/db/parts'
import type { DayOfWeek } from '@/types/plan'
import type { MealSlot } from '@/types/preferences'
import type { ComponentType, DietaryTag, RegionalTag } from '@/types/component'

const COMPONENT_TYPE_MAP: Record<'base' | 'curry' | 'subzi' | 'extras', ComponentType> = {
  base: 'base',
  curry: 'curry',
  subzi: 'subzi',
  extras: 'extra',  // 'extras' lock key maps to 'extra' ComponentType
}

const PICKER_TITLES: Record<'base' | 'curry' | 'subzi' | 'extras', string> = {
  base: 'Pick Base',
  curry: 'Pick Curry',
  subzi: 'Pick Subzi',
  extras: 'Pick Extras',
}

interface MealPickerSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  day: DayOfWeek
  slot: MealSlot
  componentType: 'base' | 'curry' | 'subzi' | 'extras'
}

export function MealPickerSheet({ open, onOpenChange, day, slot, componentType }: MealPickerSheetProps) {
  const [searchText, setSearchText] = useState('')
  const [activeDietaryTags, setActiveDietaryTags] = useState<DietaryTag[]>([])
  const [activeRegionalTags, setActiveRegionalTags] = useState<RegionalTag[]>([])
  const swapComponent = usePlanStore(s => s.swapComponent)
  const plan = usePlanStore(s => s.plan)
  const planningInput = useLiveQuery(() => (open ? loadPlanningInput() : undefined), [open])

  const dbComponentType = COMPONENT_TYPE_MAP[componentType]

  // The dishes of the converted part of this slot's type (found by `legacy`).
  const parts = useLiveQuery(() => getParts(), [], undefined)
  const partId = parts?.find((p) => p.legacy === dbComponentType)?.id
  const components = useLiveQuery(
    () => (partId === undefined ? [] : getComponentsByPart(partId)),
    [partId],
    [],
  )

  const filtered = useMemo(
    () => filterComponents(components ?? [], searchText, activeDietaryTags, activeRegionalTags),
    [components, searchText, activeDietaryTags, activeRegionalTags],
  )

  // Choices that would break a hard rule in this plan are still offered, as overrides.
  // Scored over every component, not the filtered list, so typing in search does not re-score.
  const conflicts = useMemo(
    () => {
      if (!planningInput || !plan || !components || partId === undefined) return new Map<number, PlanProblem[]>()
      // Bridge until the board holds plans by part: a pick here takes the place of the whole part.
      const byPart = withPartEmptied(toPartPlan(plan, legacyPartIds(planningInput.parts)), `${day}-${slot}`, partId, planningInput.parts[0].id)
      return slotConflicts(planningInput, byPart, day, slot, partId, components.map(c => c.id))
    },
    [planningInput, plan, components, day, slot, partId],
  )

  const sections = useMemo(() => {
    const fits = filtered.filter(component => !conflicts.has(component.id))
    const overrides = filtered.filter(component => conflicts.has(component.id))

    if (fits.length === 0 || overrides.length === 0) {
      return null
    }

    return [
      { title: 'Fits your rules', items: fits },
      { title: 'Breaks a rule', items: overrides },
    ]
  }, [conflicts, filtered])

  function toggleDietaryTag(tag: DietaryTag) {
    setActiveDietaryTags(prev =>
      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
    )
  }

  function toggleRegionalTag(tag: RegionalTag) {
    setActiveRegionalTags(prev =>
      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
    )
  }

  function handleSelect(componentId: number) {
    swapComponent(day, slot, componentType, componentId)
    // Reset filters and close
    setSearchText('')
    setActiveDietaryTags([])
    setActiveRegionalTags([])
    onOpenChange(false)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[70vh] flex flex-col">
        <SheetHeader>
          <SheetTitle>{PICKER_TITLES[componentType]}</SheetTitle>
        </SheetHeader>

        <div className="px-4 pb-2 space-y-3">
          {/* Search */}
          <Input
            placeholder={`Search ${dbComponentType}s...`}
            value={searchText}
            onChange={e => setSearchText(e.target.value)}
            className="h-9"
          />

          <TagFilter
            dietary={activeDietaryTags}
            regional={activeRegionalTags}
            onToggleDietary={toggleDietaryTag}
            onToggleRegional={toggleRegionalTag}
          />
        </div>

        {/* Component list */}
        <div className="flex-1 overflow-y-auto px-4 pb-4">
          {filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">
              No {dbComponentType}s match your filters. Try clearing a tag.
            </p>
          ) : sections ? (
            <div className="space-y-4">
              {sections.map(section => (
                <section key={section.title} className="space-y-1">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {section.title}
                  </p>
                  {section.items.map(c => (
                    <button
                      key={c.id}
                      onClick={() => handleSelect(c.id)}
                      className="w-full flex items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-accent/10 transition-colors"
                    >
                      <span className="min-w-0">
                        <span className="block font-medium">{c.name}</span>
                        {conflicts.get(c.id)?.map(p => (
                          <span key={p.reason} className="block text-xs text-muted-foreground">{p.reason}</span>
                        ))}
                      </span>
                      <div className="flex gap-1 shrink-0">
                        {c.dietary_tags.map(tag => (
                          <Badge key={tag} variant="outline" className="text-xs">
                            {tag}
                          </Badge>
                        ))}
                        {c.regional_tags.map(tag => (
                          <Badge key={tag} variant="outline" className="text-xs">
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    </button>
                  ))}
                </section>
              ))}
            </div>
          ) : (
            <div className="space-y-1">
              {filtered.map(c => (
                <button
                  key={c.id}
                  onClick={() => handleSelect(c.id)}
                  className="w-full flex items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-accent/10 transition-colors"
                >
                  <span className="font-medium">{c.name}</span>
                  <div className="flex gap-1 shrink-0">
                    {c.dietary_tags.map(tag => (
                      <Badge key={tag} variant="outline" className="text-xs">
                        {tag}
                      </Badge>
                    ))}
                    {c.regional_tags.map(tag => (
                      <Badge key={tag} variant="outline" className="text-xs">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
