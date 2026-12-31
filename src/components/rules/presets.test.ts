import { describe, expect, it } from 'vitest'
import { is } from '@/planner'
import { describeSpec, libraryNames, parseSpec } from '@/rules'
import { CONVERTED_TAG_GROUPS, convertedValueIds } from '@/db/parts'
import type { TagGroupRecord } from '@/types/tags'
import { rulePresets } from './presets'

// The converted parts renamed and out of id order: presets find Subzi and Curry by `legacy`.
const PARTS = [
  { id: 9, name: 'Base', legacy: 'base' as const },
  { id: 5, name: 'Curry', legacy: 'curry' as const },
  { id: 7, name: 'Subzi', legacy: 'subzi' as const },
  { id: 6, name: 'Extras', legacy: 'extra' as const },
]

const group = (id: number, name: string, legacy: TagGroupRecord['legacy'], values: string[]): TagGroupRecord => ({
  id, name, position: id, multiple: true, legacy, created_at: '',
  values: values.map((n, i) => ({ id: i + 1, name: n })),
})
// The converted groups renamed and out of id order, with a user's group named like one: presets find them by `legacy`.
const TAG_GROUPS: TagGroupRecord[] = [
  group(12, 'Meat or not', 'dietary', [...CONVERTED_TAG_GROUPS.dietary.values]),
  group(11, 'Main protein', 'protein', [...CONVERTED_TAG_GROUPS.protein.values]),
  group(3, 'Protein', undefined, ['fish', 'paneer']),
]
const tag = (g: number, key: 'dietary' | 'protein', value: string) => `${g}:${convertedValueIds(key).get(value)}`

describe('rule presets', () => {
  it('name the Subzi and Curry parts by id and read as before', () => {
    const presets = rulePresets(PARTS, TAG_GROUPS)
    const names = libraryNames({ dishes: [], categories: [], parts: PARTS, tagGroups: TAG_GROUPS })
    const read = (id: string) => {
      const parsed = parseSpec(presets.find((p) => p.id === id)!.spec)
      if (!parsed.ok) throw new Error(parsed.message)
      return describeSpec(parsed.spec, names)
    }
    expect(presets.find((p) => p.id === 'no-repeat-subzi')!.spec).toEqual({ template: 'no_repeat', params: { match: is('part', 7) } })
    expect(read('no-repeat-subzi')).toBe("Don't repeat subzis in the week")
    expect(read('curry-spacing')).toBe("Don't repeat curries within 3 days")
    expect(JSON.stringify(presets)).not.toMatch(/componentType/)
  })

  it('match tags of the converted groups, found by legacy, never the old tag fields', () => {
    const presets = rulePresets(PARTS, TAG_GROUPS)
    const match = (id: string) => (presets.find((p) => p.id === id)!.spec.params as { match: unknown }).match
    expect(match('fish-fridays')).toEqual(is('tags', tag(11, 'protein', 'fish')))
    expect(match('no-paneer-weekdays')).toEqual(is('tags', tag(11, 'protein', 'paneer')))
    expect(match('non-veg-cap')).toEqual(is('tags', tag(12, 'dietary', 'non-veg')))
    expect(JSON.stringify(presets)).not.toMatch(/protein_tag|dietary_tags/)
    const parsed = parseSpec(presets.find((p) => p.id === 'fish-fridays')!.spec)
    if (!parsed.ok) throw new Error(parsed.message)
    expect(describeSpec(parsed.spec, libraryNames({ dishes: [], categories: [], parts: PARTS, tagGroups: TAG_GROUPS })))
      .toMatch(/^Dishes whose Main protein is fish/)
  })

  it('leave out a preset whose part, tag group or tag value the library does not have', () => {
    expect(rulePresets([{ id: 1, legacy: 'base' }], TAG_GROUPS).map((p) => p.id)).toEqual(['no-weekday-breakfast', 'fish-fridays', 'no-paneer-weekdays', 'non-veg-cap'])
    expect(rulePresets(PARTS, []).map((p) => p.id)).toEqual(['no-weekday-breakfast', 'no-repeat-subzi', 'curry-spacing'])
    // "fish" deleted from the converted protein group.
    const noFish = TAG_GROUPS.map((g) => (g.legacy === 'protein' ? { ...g, values: g.values.filter((v) => v.name !== 'fish') } : g))
    expect(rulePresets(PARTS, noFish).map((p) => p.id)).toEqual(['no-weekday-breakfast', 'no-repeat-subzi', 'curry-spacing', 'no-paneer-weekdays', 'non-veg-cap'])
  })
})
