'use client'

import { useState, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { TagFilter } from '@/components/ui/TagFilter'
import { getComponentsByPart } from '@/services/food-db'
import { filterComponents } from '@/lib/filter-components'
import { usePlanStore } from '@/stores/plan-store'
import { loadPlanningInput } from '@/services/planning'
import { slotConflicts, type PlanProblem } from '@/services/plan-generation'
import { useLibraryLookup } from '@/components/library/LibraryLookup'
import type { DayOfWeek } from '@/types/plan'
import type { MealSlot } from '@/types/preferences'
import type { ComponentRecord, DietaryTag, RegionalTag } from '@/types/component'
import type { TagGroupRecord } from '@/types/tags'

interface MealPickerSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  day: DayOfWeek
  slot: MealSlot
  /** The part picked for. */
  part: number
  /** The dish the pick takes the place of; without it the pick is added to the part. */
  replacing?: number
}

/** A dish's tags as badge labels, group by group in the groups' order. */
function tagLabels(dish: ComponentRecord, groups: readonly TagGroupRecord[]): { key: string; label: string }[] {
  return groups.flatMap(g => (dish.tags?.[g.id] ?? []).flatMap(v => {
    const value = g.values.find(x => x.id === v)
    return value ? [{ key: `${g.id}-${v}`, label: value.name }] : []
  }))
}

export function MealPickerSheet({ open, onOpenChange, day, slot, part, replacing }: MealPickerSheetProps) {
  const [searchText, setSearchText] = useState('')
  const [activeDietaryTags, setActiveDietaryTags] = useState<DietaryTag[]>([])
  const [activeRegionalTags, setActiveRegionalTags] = useState<RegionalTag[]>([])
  const swapDish = usePlanStore(s => s.swapDish)
  const plan = usePlanStore(s => s.plan)
  const planningInput = useLiveQuery(() => (open ? loadPlanningInput() : undefined), [open])
  const lookup = useLibraryLookup()
  const partName = lookup.parts.find(p => p.id === part)?.name

  // The dishes of the part.
  const components = useLiveQuery(() => getComponentsByPart(part), [part], [])

  const filtered = useMemo(
    () => filterComponents(components ?? [], searchText, activeDietaryTags, activeRegionalTags),
    [components, searchText, activeDietaryTags, activeRegionalTags],
  )

  // Choices that would break a hard rule in this plan are still offered, as overrides.
  // Scored over every component, not the filtered list, so typing in search does not re-score.
  const conflicts = useMemo(
    () => {
      if (!planningInput || !plan || !components || !planningInput.parts.some(p => p.id === part)) return new Map<number, PlanProblem[]>()
      return slotConflicts(planningInput, plan, day, slot, part, components.map(c => c.id), replacing)
    },
    [planningInput, plan, components, day, slot, part, replacing],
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
    swapDish(`${day}-${slot}`, part, componentId, replacing)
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
          <SheetTitle>{partName ?? 'Pick a dish'}</SheetTitle>
          <SheetDescription>{replacing === undefined ? 'Pick a dish to add.' : 'Pick a dish to swap in.'}</SheetDescription>
        </SheetHeader>

        <div className="px-4 pb-2 space-y-3">
          {/* Search */}
          <Input
            placeholder="Search dishes..."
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
              No dishes match your filters. Try clearing a tag.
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
                        <TagBadges dish={c} groups={lookup.tagGroups} />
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
                    <TagBadges dish={c} groups={lookup.tagGroups} />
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

function TagBadges({ dish, groups }: { dish: ComponentRecord; groups: readonly TagGroupRecord[] }) {
  return tagLabels(dish, groups).map(({ key, label }) => (
    <Badge key={key} variant="outline" className="text-xs">
      {label}
    </Badge>
  ))
}
