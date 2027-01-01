'use client'

import { Fragment, useMemo } from 'react'
import { Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { isNoneName } from '@/lib/tag-names'
import { describeDays, describeMeals, readOwned, shortLink } from '@/rules'
import { ComponentForm } from './ComponentForm'
import { linkNames, useLibraryLookup } from './LibraryLookup'
import { DeleteConfirmStrip } from './DeleteConfirmStrip'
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
  // What the dish is: its category, then its tags by group. A "none" tells a reader nothing, so it is left out here.
  const about = [
    ...(category ? [[category.name]] : []),
    ...lookup.tagGroups.map((group) => (component.tags?.[group.id] ?? []).flatMap((id) => {
      const value = group.values.find((v) => v.id === id)
      return value && !isNoneName(value.name) ? [value.name] : []
    })),
  ].filter((names) => names.length > 0)
  // The dish's part; for a dish stored without one, known once the parts have loaded.
  const partId = component.part_id
  // Compatible bases (curry, subzi), clashing curry types (extra) and specific days live in rules the
  // component owns; without them it goes with anything, on any day.
  const ownedRules = useMemo(() => lookup.rules.filter((r) => r.owner_component_id === component.id), [lookup.rules, component.id])
  const owned = readOwned(ownedRules, lookup.parts)
  const names = useMemo(() => linkNames(lookup), [lookup])
  // How it is planned, where that differs from any other dish.
  const planning = [
    component.frequency === 'frequent' ? 'Frequent' : component.frequency === 'rare' ? 'Rare' : undefined,
    describeDays(owned.days),
    describeMeals(owned.meals),
    ...owned.links.filter((link) => link.values.length > 0).map((link) => shortLink(link, names)),
  ].filter((text) => text !== undefined)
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
        <div className="min-w-0 flex-1 space-y-0.5 py-1 text-sm">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 font-medium wrap-break-word">{component.name}</span>
            {showsNeverAutoWarning && <Badge variant="destructive" className="shrink-0">Not auto-selected</Badge>}
          </div>
          {about.length > 0 && (
            <p className="text-muted-foreground">
              {about.map((group, i) => (
                <Fragment key={i}>
                  {i > 0 && ' · '}
                  {group.map((name, j) => <Fragment key={j}>{j > 0 && ', '}<span>{name}</span></Fragment>)}
                </Fragment>
              ))}
            </p>
          )}
          {planning.length > 0 && (
            <p>{planning.map((text, i) => <Fragment key={i}>{i > 0 && ' · '}<span>{text}</span></Fragment>)}</p>
          )}
        </div>

        {/* Delete button with tooltip */}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="min-w-[44px] min-h-[44px] shrink-0 text-muted-foreground"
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
