'use client'

import { Badge } from '@/components/ui/badge'
import type { TagGroupRecord } from '@/types/tags'

interface TagFilterProps {
  /** The tag groups, in order: one chip per value. */
  groups: readonly TagGroupRecord[]
  /** Active value ids by tag group id. */
  active: Readonly<Record<number, readonly number[]>>
  onToggle: (groupId: number, valueId: number) => void
  /** True for a value that would match nothing; such a value stays usable while it is active. */
  isDisabled?: (groupId: number, valueId: number) => boolean
  /** Gives each group its name and a line of its own. */
  labelled?: boolean
}

export interface FilterOption<T> {
  id: T
  label: string
  on: boolean
  disabled?: boolean
}

/** The filter chips of one group. `labelled` gives the group its name and a line of its own. */
export function FilterChips<T extends string | number>({ name, options, onToggle, labelled = false }: {
  name: string
  options: readonly FilterOption<T>[]
  onToggle: (id: T) => void
  labelled?: boolean
}) {
  const chips = options.map(({ id, label, on, disabled = false }) => (
    <Badge key={id} asChild variant={on ? 'default' : 'outline'} className="cursor-pointer text-sm px-2 py-0.5 disabled:opacity-50 disabled:cursor-not-allowed">
      <button type="button" aria-pressed={on} disabled={disabled} onClick={() => onToggle(id)}>
        {label}
      </button>
    </Badge>
  ))
  if (!labelled) return <div role="group" aria-label={name} className="contents">{chips}</div>
  return (
    <div role="group" aria-label={name} className="space-y-1.5">
      <p className="text-sm text-muted-foreground">{name}</p>
      <div className="flex flex-wrap gap-2">{chips}</div>
    </div>
  )
}

/** The filter chips of every tag group, operable by keyboard and screen reader. */
export function TagFilter({ groups, active, onToggle, isDisabled, labelled = false }: TagFilterProps) {
  const chips = groups.filter((group) => !labelled || group.values.length > 0).map((group) => (
    <FilterChips
      key={group.id}
      name={group.name}
      labelled={labelled}
      onToggle={(id) => onToggle(group.id, id)}
      options={group.values.map(({ id, name }) => {
        const on = active[group.id]?.includes(id) ?? false
        return { id, label: name, on, disabled: !on && (isDisabled?.(group.id, id) ?? false) }
      })}
    />
  ))
  return labelled ? chips : <div className="flex flex-wrap gap-2">{chips}</div>
}
