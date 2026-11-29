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
}

/** One row of filter chips per tag group, operable by keyboard and screen reader. */
export function TagFilter({ groups, active, onToggle, isDisabled }: TagFilterProps) {
  return (
    <div className="flex flex-wrap gap-2">
      {groups.map(group => (
        <div key={group.id} role="group" aria-label={group.name} className="contents">
          {group.values.map(value => {
            const on = active[group.id]?.includes(value.id) ?? false
            const disabled = !on && (isDisabled?.(group.id, value.id) ?? false)
            return (
              <Badge key={value.id} asChild variant={on ? 'default' : 'outline'} className="cursor-pointer text-sm px-2 py-0.5 disabled:opacity-50 disabled:cursor-not-allowed">
                <button type="button" aria-pressed={on} disabled={disabled} onClick={() => onToggle(group.id, value.id)}>
                  {value.name}
                </button>
              </Badge>
            )
          })}
        </div>
      ))}
    </div>
  )
}
