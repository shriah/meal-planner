'use client'

import { useEffect, useId, useState, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { SlidersHorizontal, X } from 'lucide-react'
import { getComponentsByPart, getRules } from '@/services/food-db'
import { getParts } from '@/services/parts-db'
import { allowedMealsOf } from '@/rules'
import { MEALS, type Meal } from '@/planner'
import { filterComponents } from '@/lib/filter-components'
import { Input } from '@/components/ui/input'
import { FilterChips, TagFilter } from '@/components/ui/TagFilter'
import { Pagination } from '@/components/ui/Pagination'
import { Button } from '@/components/ui/button'
import { ComponentRow } from './ComponentRow'
import { ComponentForm } from './ComponentForm'
import { LibraryLookupProvider, useLibraryLookup } from './LibraryLookup'
import { EmptyState } from '@/components/patterns/EmptyState'
import { Panel } from '@/components/patterns/Panel'

/** Dishes shown per page. */
export const PAGE_SIZE = 25

interface ComponentTabProps {
  partId: number
  /** The part's name. */
  label: string
  /** A dish to open and scroll to, from a deep link (`/library#dish-3`). */
  focusId?: number
}

export function ComponentTab(props: ComponentTabProps) {
  return (
    <LibraryLookupProvider>
      <ComponentTabBody {...props} />
    </LibraryLookupProvider>
  )
}

function ComponentTabBody({ partId, label, focusId }: ComponentTabProps) {
  const [searchText, setSearchText] = useState('')
  // Active filter values by tag group id.
  const [activeTags, setActiveTags] = useState<Record<number, number[]>>({})
  const { tagGroups } = useLibraryLookup()
  const [activeMeal, setActiveMeal] = useState<Meal | null>(null)
  const [filtering, setFiltering] = useState(false)
  const filtersId = useId()
  const [page, setPage] = useState(0)
  const [expandedId, setExpandedId] = useState<number | null>(focusId ?? null)
  // A deep link that arrives while this tab is open expands its dish too.
  const [seenFocusId, setSeenFocusId] = useState(focusId)
  if (focusId !== seenFocusId) {
    setSeenFocusId(focusId)
    if (focusId !== undefined) setExpandedId(focusId)
  }
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<number | null>(null)
  const [addingNew, setAddingNew] = useState(false)

  const components = useLiveQuery(() => getComponentsByPart(partId), [partId], [])
  const parts = useLiveQuery(getParts, [], undefined)
  // The meal filter is for the first part's dishes (the ones a meal is built on).
  const isFirstPart = parts?.[0]?.id === partId

  const rules = useLiveQuery(getRules, [], [])

  const filtered = useMemo(() => {
    const byTags = filterComponents(components ?? [], searchText, activeTags)
    return isFirstPart && activeMeal ? byTags.filter(c => allowedMealsOf(c, rules, parts).includes(activeMeal)) : byTags
  }, [isFirstPart, components, rules, parts, searchText, activeTags, activeMeal])

  const lastPage = Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1)
  const currentPage = Math.min(page, lastPage)
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)

  function toggleTag(groupId: number, valueId: number) {
    setPage(0)
    setActiveTags(prev => {
      const values = prev[groupId] ?? []
      return { ...prev, [groupId]: values.includes(valueId) ? values.filter(v => v !== valueId) : [...values, valueId] }
    })
  }

  function toggleMeal(meal: Meal) {
    setPage(0)
    setActiveMeal(activeMeal === meal ? null : meal)
  }

  // Named with their group, as "none" alone says nothing.
  const chosen = [
    ...(isFirstPart && activeMeal ? [{ key: 'meal', text: `Meal: ${activeMeal}`, remove: () => toggleMeal(activeMeal) }] : []),
    ...tagGroups.flatMap(group => group.values.filter(v => activeTags[group.id]?.includes(v.id)).map(v => (
      { key: `${group.id}-${v.id}`, text: `${group.name}: ${v.name}`, remove: () => toggleTag(group.id, v.id) }
    ))),
  ]

  // A value is disabled when no dish would match with it added to the other active filters
  // (it stays usable while active).
  function tagHasMatches(groupId: number, valueId: number): boolean {
    if (activeTags[groupId]?.includes(valueId)) return true
    return filterComponents(components ?? [], searchText, { ...activeTags, [groupId]: [...(activeTags[groupId] ?? []), valueId] }).length > 0
  }

  const hasFocusedDish = focusId !== undefined && (components ?? []).some(c => c.id === focusId)
  // A deep link shows the page its dish is on, then scrolls to it.
  const focusPage = hasFocusedDish ? Math.floor(filtered.findIndex(c => c.id === focusId) / PAGE_SIZE) : -1
  const [jumpedTo, setJumpedTo] = useState<number | undefined>()
  if (focusPage >= 0 && jumpedTo !== focusId) {
    setJumpedTo(focusId)
    setPage(focusPage)
  }
  const focusVisible = visible.some(c => c.id === focusId)
  useEffect(() => {
    if (focusVisible) document.getElementById(`dish-${focusId}`)?.scrollIntoView?.({ block: 'center' })
  }, [focusVisible, focusId])

  const isEmpty = (components ?? []).length === 0
  const noResults = !isEmpty && filtered.length === 0

  return (
    <div className="mt-4 space-y-3">
      <div className="flex items-center gap-2">
        <Input
          type="search"
          placeholder={`Search ${label}...`}
          value={searchText}
          onChange={e => { setSearchText(e.target.value); setPage(0) }}
          className="h-11 min-w-0 flex-1 text-sm md:text-sm"
        />
        <Button
          variant="outline"
          className="h-11 px-3 text-sm"
          aria-expanded={filtering}
          aria-controls={filtersId}
          onClick={() => setFiltering(!filtering)}
        >
          <SlidersHorizontal /> Filters{chosen.length > 0 && ` (${chosen.length})`}
        </Button>
      </div>

      {filtering && (
        <Panel id={filtersId} className="space-y-4 p-4">
          {/* First part only: dishes that may be planned at the chosen meal */}
          {isFirstPart && (
            <FilterChips name="Meal" labelled onToggle={toggleMeal} options={MEALS.map(meal => ({ id: meal, label: meal, on: activeMeal === meal }))} />
          )}
          <TagFilter labelled groups={tagGroups} active={activeTags} onToggle={toggleTag} isDisabled={(g, v) => !tagHasMatches(g, v)} />
        </Panel>
      )}

      {/* What the list is narrowed to, also while the filters are closed */}
      {chosen.length > 0 && (
        <div role="group" aria-label="Chosen filters" className="flex flex-wrap items-center gap-2">
          {chosen.map(({ key, text, remove }) => (
            <Button key={key} variant="secondary" size="lg" className="text-sm" aria-label={`Remove filter ${text}`} onClick={remove}>
              {text} <X />
            </Button>
          ))}
          <Button variant="ghost" size="lg" className="text-sm" onClick={() => { setActiveTags({}); setActiveMeal(null); setPage(0) }}>Clear all</Button>
        </div>
      )}

      {/* Empty state: no components at all */}
      {isEmpty && <EmptyState title={`No ${label} dishes yet`}>Add your first {label} dish to start building your library.</EmptyState>}

      {/* Empty state: no search results */}
      {noResults && <EmptyState title="Nothing matches those filters">Try a different name or clear your filters.</EmptyState>}

      {/* Component list */}
      {!isEmpty && filtered.length > 0 && (
        <Panel divided>
          {visible.map(item => (
            <ComponentRow
              key={item.id}
              component={item}
              expanded={item.id === expandedId}
              confirmingDelete={item.id === confirmingDeleteId}
              onExpand={() => setExpandedId(item.id)}
              onCollapse={() => setExpandedId(null)}
              onRequestDelete={() => setConfirmingDeleteId(item.id)}
              onCancelDelete={() => setConfirmingDeleteId(null)}
              onDelete={() => {
                setConfirmingDeleteId(null)
                if (expandedId === item.id) setExpandedId(null)
              }}
            />
          ))}
        </Panel>
      )}

      <Pagination page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />

      {/* Add new inline form */}
      {addingNew && (
        <Panel className="p-4">
          <ComponentForm
            partId={partId}
            mode="add"
            onSave={() => setAddingNew(false)}
            onDiscard={() => setAddingNew(false)}
          />
        </Panel>
      )}

      {/* Add button */}
      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Button
          variant="default"
          onClick={() => {
            setAddingNew(true)
            setExpandedId(null)
          }}
          disabled={addingNew}
        >
          + Add {label}
        </Button>
      </div>
    </div>
  )
}
