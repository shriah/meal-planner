'use client'

import { useMemo } from 'react'
import { Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { describeDays, describeMeals, readOwned, shortLink } from '@/rules'
import { ComponentForm } from './ComponentForm'
import { linkNames, useLibraryLookup } from './LibraryLookup'
import { DeleteConfirmStrip } from './DeleteConfirmStrip'
import { linkKey } from './links/LinkList'
import type { ComponentRecord } from '@/types/component'

interface ComponentRowProps {
  component: ComponentRecord
  expanded: boolean
  confirmingDelete: boolean
  onExpand: () => void
  onCollapse: () => void
  onRequestDelete: () => void
  onCancelDelete: () => void
  onDelete: () => void
}

export function ComponentRow({
  component,
  expanded,
  confirmingDelete,
  onExpand,
  onCollapse,
  onRequestDelete,
  onCancelDelete,
  onDelete,
}: ComponentRowProps) {
  const lookup = useLibraryLookup()
  // The dish's category and tags, read by id from the lookup (a deleted one is not shown).
  const category = component.category_id == null ? undefined : lookup.categories.find((c) => c.id === component.category_id)
  const tagBadges = lookup.tagGroups.flatMap((group, i) =>
    (component.tags?.[group.id] ?? []).flatMap((valueId) => {
      const value = group.values.find((v) => v.id === valueId)
      return value ? [{ key: `${group.id}-${valueId}`, text: value.name, first: i === 0 }] : []
    }))
  // The dish's part; for a dish stored without one, known once the parts have loaded.
  const partId = component.part_id
  // Compatible bases (curry, subzi), clashing curry types (extra) and specific days live in rules the
  // component owns; without them it goes with anything, on any day.
  const ownedRules = useMemo(() => lookup.rules.filter((r) => r.owner_component_id === component.id), [lookup.rules, component.id])
  const owned = readOwned(ownedRules, lookup.parts)
  const names = useMemo(() => linkNames(lookup), [lookup])
  const linkBadges = owned.links
    .filter((link) => link.values.length > 0)
    .map((link, i) => ({ key: linkKey(link, i), text: shortLink(link, names) }))
  const dayLabel = describeDays(owned.days)
  const mealLabel = describeMeals(owned.meals)
  const showsNeverAutoWarning = owned.neverAuto

  function handleRowClick() {
    if (expanded) {
      onCollapse()
    } else {
      onExpand()
    }
  }

  function handleDeleteClick(e: React.MouseEvent) {
    e.stopPropagation()
    onRequestDelete()
  }

  return (
    <div id={`dish-${component.id}`}>
      {/* Collapsed row — 48px min height */}
      <div
        className="flex min-h-[48px] items-center gap-2 px-4 py-2 cursor-pointer hover:bg-muted/40 transition-colors"
        onClick={handleRowClick}
        role="button"
        tabIndex={0}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            handleRowClick()
          }
        }}
      >
        {/* The name has a line of its own on a phone, where its badges would leave it no room. */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="basis-full text-sm wrap-break-word sm:min-w-48 sm:flex-1 sm:basis-0">{component.name}</span>

          {/* Tag badges, by group in group order */}
          <div className="flex gap-1 flex-wrap">
            {tagBadges.map(tag => (
              <Badge key={tag.key} variant={tag.first ? 'secondary' : 'outline'} className="shrink-0 text-sm px-2 py-0.5">
                {tag.text}
              </Badge>
            ))}
          </div>

          {category && (
            <Badge variant="secondary" className="shrink-0 text-sm px-2 py-0.5">
              {category.name}
            </Badge>
          )}

          {(component.frequency === 'frequent' || component.frequency === 'rare') && (
            <Badge variant="outline" className="shrink-0 text-sm px-2 py-0.5">
              {component.frequency === 'frequent' ? 'Frequent' : 'Rare'}
            </Badge>
          )}

          {dayLabel && (
            <Badge variant="outline" className="shrink-0 text-sm px-2 py-0.5">
              {dayLabel}
            </Badge>
          )}

          {mealLabel && (
            <Badge variant="outline" className="shrink-0 text-sm px-2 py-0.5">
              {mealLabel}
            </Badge>
          )}

          {linkBadges.map((badge) => (
            <Badge key={badge.key} variant="outline" className="shrink-0 text-sm px-2 py-0.5">
              {badge.text}
            </Badge>
          ))}

          {showsNeverAutoWarning && (
            <Badge variant="destructive" className="shrink-0 text-sm px-2 py-0.5">
              Not auto-selected
            </Badge>
          )}
        </div>

        {/* Delete button with tooltip */}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="min-w-[44px] min-h-[44px] shrink-0"
                aria-label={`Delete ${component.name}`}
                onClick={handleDeleteClick}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              Delete {component.name}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>

      {/* Delete confirmation strip */}
      {confirmingDelete && (
        <DeleteConfirmStrip
          componentName={component.name}
          componentId={component.id}
          onDeleted={onDelete}
          onCancel={onCancelDelete}
        />
      )}

      {/* Expanded inline editor */}
      {expanded && !confirmingDelete && (
        <div className="px-4 pb-4 border-t border-border">
          {partId !== undefined && (
            <ComponentForm
              component={component}
              partId={partId}
              mode="edit"
              onSave={onCollapse}
              onDiscard={onCollapse}
            />
          )}
        </div>
      )}
    </div>
  )
}
