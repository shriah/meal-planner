import { is } from '@/planner'
import type { PlannerPart } from '@/planner'
import type { RuleSpecInput } from '@/rules'
import { convertedValueIds } from '@/db/parts'
import type { ConvertedTagGroupKey, TagGroupRecord } from '@/types/tags'

export interface RulePreset {
  id: string
  name: string
  spec: RuleSpecInput
}

type PresetTagGroup = Pick<TagGroupRecord, 'id' | 'legacy'> & { values: readonly { id: number }[] }

/**
 * Ready-made rules users can add with one click, over the library's parts and tag groups. A preset about the part that
 * was Subzi or Curry, or about a value of a converted tag group (each found by `legacy`, never by name), is left out
 * when the library has no such part, group or value.
 */
export function rulePresets(parts: readonly Pick<PlannerPart, 'id' | 'legacy'>[], tagGroups: readonly PresetTagGroup[]): RulePreset[] {
  const partOf = (legacy: PlannerPart['legacy']) => parts.find((p) => p.legacy === legacy)?.id
  const subzi = partOf('subzi')
  const curry = partOf('curry')
  /** The converted group's tag that was the old value `value`: a converted value's id is its place in the old list. */
  const tagOf = (legacy: ConvertedTagGroupKey, value: string): string | undefined => {
    const group = tagGroups.find((g) => g.legacy === legacy)
    const id = convertedValueIds(legacy).get(value)
    return group && id !== undefined && group.values.some((v) => v.id === id) ? `${group.id}:${id}` : undefined
  }
  const fish = tagOf('protein', 'fish')
  const paneer = tagOf('protein', 'paneer')
  const nonVeg = tagOf('dietary', 'non-veg')
  return [
    {
      id: 'no-weekday-breakfast',
      name: 'No breakfast on weekdays',
      spec: { template: 'skip_meal', params: { scope: { days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'], meals: ['breakfast'] } } },
    },
    ...(fish === undefined ? [] : [{
      id: 'fish-fridays',
      name: 'Fish on Fridays',
      spec: { template: 'limit', params: { match: is('tags', fish), per: 'day', min: 1, scope: { days: ['friday'] } } },
    } satisfies RulePreset]),
    ...(subzi === undefined ? [] : [{
      id: 'no-repeat-subzi',
      name: 'No repeated subzi in the week',
      spec: { template: 'no_repeat', params: { match: is('part', subzi) } },
    } satisfies RulePreset]),
    ...(curry === undefined ? [] : [{
      id: 'curry-spacing',
      name: 'Same curry not within 3 days',
      spec: { template: 'no_repeat', params: { match: is('part', curry), within: 3 } },
    } satisfies RulePreset]),
    ...(paneer === undefined ? [] : [{
      id: 'no-paneer-weekdays',
      name: 'No paneer on weekdays',
      spec: { template: 'exclude', params: { match: is('tags', paneer), scope: { days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] } } },
    } satisfies RulePreset]),
    ...(nonVeg === undefined ? [] : [{
      id: 'non-veg-cap',
      name: 'At most 2 non-veg dishes a week',
      spec: { template: 'limit', params: { match: is('tags', nonVeg), per: 'week', max: 2 } },
    } satisfies RulePreset]),
  ]
}
