'use client'

import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { FIELDS, TRUE, type Matcher } from '@/planner'
import {
  CONDITION_FIELDS, describeMatcher, fromMatcher, tagGroupOf, toMatcher,
  type Condition, type ConditionGroup, type ConditionValue, type Names, type ReadableField,
} from '@/rules'
import type { ComponentRecord } from '@/types/component'
import type { CategoryRecord } from '@/types/category'
import type { PartRecord } from '@/types/part'
import type { TagGroupRecord } from '@/types/tags'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { MultiPicker, type Option } from './widgets'

/**
 * The dishes as options, by name, each labelled with the part it is in ("Kheer (Dessert)"). A dish whose part is not
 * among `parts` shows its name alone.
 */
export function dishOptions(components: readonly ComponentRecord[], parts: readonly PartRecord[]): Option<number>[] {
  return [...components].sort((a, b) => a.name.localeCompare(b.name)).map((c) => {
    const part = parts.find((p) => p.id === c.part_id)
    return { value: c.id as number, label: part ? `${c.name} (${part.name})` : c.name }
  })
}

export interface EditorData {
  components: ComponentRecord[]
  /** The meal's parts, in meal order. */
  parts: PartRecord[]
  /** Every category, of every part. */
  categories: CategoryRecord[]
  /** Every tag group, in order. */
  tagGroups: TagGroupRecord[]
  names: Names
}

/** The categories of the part carrying `legacy`, by name; none when the library has no such part. */
function legacyPartCategories(data: EditorData, legacy: 'base' | 'extra'): Option<ConditionValue>[] {
  const part = data.parts.find((p) => p.legacy === legacy)
  return data.categories
    .filter((c) => part !== undefined && c.part_id === part.id)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({ value: c.id, label: c.name }))
}

const FIELD_LABELS: Record<ReadableField, string> = {
  part: 'Part',
  id: 'Dish',
  category: 'Category',
  tags: 'Tag',
  // Fields of rules written before rules named parts: still shown and edited, never offered for a new condition.
  componentType: 'Type',
  base_category_id: 'Base category',
  extra_category_id: 'Extra category',
  curry_category: 'Curry type',
  dietary_tags: 'Dietary',
  protein_tag: 'Protein',
  regional_tags: 'Region',
  occasion_tags: 'Occasion',
  frequency: 'Frequency',
}

function valueOptions(field: ReadableField, data: EditorData, tagGroup?: number): Option<ConditionValue>[] {
  switch (field) {
    case 'tags':
      // One group's values, as `"<group>:<value>"` tags.
      return (data.tagGroups.find((g) => g.id === tagGroup)?.values ?? []).map((v) => ({ value: `${tagGroup}:${v.id}`, label: v.name }))
    case 'id':
      return dishOptions(data.components, data.parts)
    case 'part':
      return data.parts.map((p) => ({ value: p.id, label: p.name }))
    case 'category':
      // Every part's categories, in meal order: "Rice-based (Base)".
      return data.parts.flatMap((p) => data.categories
        .filter((c) => c.part_id === p.id)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((c) => ({ value: c.id, label: `${c.name} (${p.name})` })))
    // Old fields of stored rules: the categories of the starting Base or Extras part, found by its stored marker.
    case 'base_category_id':
      return legacyPartCategories(data, 'base')
    case 'extra_category_id':
      return legacyPartCategories(data, 'extra')
    default: {
      const options: readonly string[] = FIELDS[field].options
      return options.map((o) => ({ value: o, label: o }))
    }
  }
}

/** The fields a condition may switch to: the offered ones, and its own when it holds an older field. */
const fieldsFor = (field: ReadableField): ReadableField[] =>
  (CONDITION_FIELDS as readonly ReadableField[]).includes(field) ? [...CONDITION_FIELDS] : [field, ...CONDITION_FIELDS]

/** Edit a matcher as conditions joined by "all" or "any". */
export function ConditionEditor({ label, value, onChange, data }: {
  label: string
  value: Matcher
  onChange: (next: Matcher) => void
  data: EditorData
}) {
  const group = fromMatcher(value)
  // The tag group chosen for a tags condition that has no value yet, by condition index: the matcher cannot hold it.
  const [pendingTagGroups, setPendingTagGroups] = useState<Record<number, number>>({})

  if (!group) {
    return (
      <div className="space-y-2 rounded-md border border-dashed p-3 text-sm">
        <p>This condition is too complex to edit here: <span className="font-medium">{describeMatcher(value, data.names)}</span></p>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange(TRUE)}>Replace with simple conditions</Button>
      </div>
    )
  }

  const update = (next: ConditionGroup) => onChange(toMatcher(next))
  const setCondition = (i: number, c: Condition) => update({ ...group, conditions: group.conditions.map((x, j) => (j === i ? c : x)) })
  const setPending = (i: number, tagGroup: number | undefined) => setPendingTagGroups((p) => {
    const next = { ...p }
    if (tagGroup === undefined) delete next[i]
    else next[i] = tagGroup
    return next
  })
  /** A tags condition's group: its values', else the one just chosen. */
  const tagGroupFor = (c: Condition, i: number): number | undefined => (c.values.length ? tagGroupOf(c.values[0]) : pendingTagGroups[i])
  const removeCondition = (i: number) => {
    // Pending groups follow their conditions down a place.
    setPendingTagGroups((p) => Object.fromEntries(Object.entries(p).flatMap(([k, g]) => {
      const j = Number(k)
      return j === i ? [] : [[j > i ? j - 1 : j, g]]
    })))
    update({ ...group, conditions: group.conditions.filter((_, j) => j !== i) })
  }
  const tagGroupName = (id: number) => data.tagGroups.find((g) => g.id === id)?.name ?? `tag group #${id}`

  return (
    <div className="space-y-2" role="group" aria-label={label}>
      {group.conditions.length > 1 && (
        <Select value={group.join} onValueChange={(join) => update({ ...group, join: join as ConditionGroup['join'] })}>
          <SelectTrigger className="w-56" aria-label={`${label}: how conditions combine`}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Match all of these</SelectItem>
            <SelectItem value="any">Match any of these</SelectItem>
          </SelectContent>
        </Select>
      )}
      {group.conditions.map((c, i) => {
        const tagGroup = c.field === 'tags' ? tagGroupFor(c, i) : undefined
        const pickerLabel = c.field === 'tags' ? (tagGroup === undefined ? '' : tagGroupName(tagGroup)) : FIELD_LABELS[c.field]
        return (
          <div key={i} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
            <Select value={c.field} onValueChange={(field) => { setPending(i, undefined); setCondition(i, { field: field as ReadableField, negate: c.negate, values: [] }) }}>
              <SelectTrigger className="w-36" aria-label={`Condition ${i + 1} field`}><SelectValue /></SelectTrigger>
              <SelectContent>
                {fieldsFor(c.field).map((f) => <SelectItem key={f} value={f}>{FIELD_LABELS[f]}</SelectItem>)}
              </SelectContent>
            </Select>
            {c.field === 'tags' && (
              <Select
                value={tagGroup === undefined ? '' : String(tagGroup)}
                onValueChange={(v) => {
                  const next = Number(v)
                  if (next === tagGroup) return
                  // Values belong to one group: a new group starts with none.
                  setPending(i, next)
                  setCondition(i, { ...c, values: [] })
                }}
              >
                <SelectTrigger className="w-40" aria-label={`Condition ${i + 1} tag group`}><SelectValue placeholder="Choose a group…" /></SelectTrigger>
                <SelectContent>
                  {tagGroup !== undefined && !data.tagGroups.some((g) => g.id === tagGroup) && (
                    <SelectItem value={String(tagGroup)}>{tagGroupName(tagGroup)}</SelectItem>
                  )}
                  {data.tagGroups.map((g) => <SelectItem key={g.id} value={String(g.id)}>{g.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Select value={c.negate ? 'not' : 'is'} onValueChange={(v) => setCondition(i, { ...c, negate: v === 'not' })}>
              <SelectTrigger className="w-24" aria-label={`Condition ${i + 1} operator`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="is">is</SelectItem>
                <SelectItem value="not">is not</SelectItem>
              </SelectContent>
            </Select>
            <div className="flex-1 min-w-48">
              {(c.field !== 'tags' || tagGroup !== undefined) && (
                <MultiPicker
                  label={pickerLabel}
                  options={valueOptions(c.field, data, tagGroup)}
                  value={c.values}
                  onChange={(values) => {
                    // The group stays chosen when its last value is removed.
                    if (c.field === 'tags') setPending(i, tagGroup)
                    setCondition(i, { ...c, values })
                  }}
                  placeholder={c.values.length ? 'or…' : 'Choose…'}
                />
              )}
            </div>
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove condition ${i + 1}`} onClick={() => removeCondition(i)}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )
      })}
      <Button type="button" variant="outline" size="sm"
        onClick={() => update({ ...group, conditions: [...group.conditions, { field: 'part', negate: false, values: [] }] })}>
        <Plus className="h-4 w-4 mr-1" /> Add condition
      </Button>
    </div>
  )
}
