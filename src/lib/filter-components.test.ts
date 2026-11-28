import { describe, it, expect } from 'vitest'
import { filterComponents } from './filter-components'
import type { ComponentRecord } from '@/types/component'

// Tag groups: Diet 1 (veg 1, vegan 2, non-veg 3, jain 4), Region 2 (south 1, north 2), Spice level 9 (mild 1, hot 2).
// The dishes carry `tags` only: none of the four old tag arrays.
const dish = (id: number, name: string, tags: Record<number, number[]> = {}) =>
  ({ id, name, part_id: 1, tags, created_at: '2026-01-01T00:00:00Z' }) as unknown as ComponentRecord

const fixtures = [
  dish(1, 'Steamed Rice', { 1: [1, 2], 2: [1] }),
  dish(2, 'Dal Tadka', { 1: [1], 2: [2] }),
  dish(3, 'Dal Makhani', { 1: [1], 2: [2], 9: [1] }),
  dish(4, 'Chicken Curry', { 1: [3], 9: [2] }),
  dish(5, 'Methi Subzi', { 1: [1, 4], 2: [2] }),
  dish(6, 'No Tags'),
]

describe('filterComponents', () => {
  it('returns all components when no search text and no tags active', () => {
    expect(filterComponents(fixtures, '', {})).toEqual(fixtures)
  })

  it('treats a group with no active values as no filter', () => {
    expect(filterComponents(fixtures, '', { 1: [] })).toEqual(fixtures)
  })

  it('filters by name case-insensitively and by part of a name', () => {
    expect(filterComponents(fixtures, 'RICE', {}).map(c => c.name)).toEqual(['Steamed Rice'])
    expect(filterComponents(fixtures, 'dal', {}).map(c => c.name)).toEqual(['Dal Tadka', 'Dal Makhani'])
  })

  it('filters by one value of a group', () => {
    expect(filterComponents(fixtures, '', { 2: [1] }).map(c => c.name)).toEqual(['Steamed Rice'])
  })

  it('keeps a dish whose only tag is a value of a group the user made', () => {
    expect(filterComponents(fixtures, '', { 9: [2] }).map(c => c.name)).toEqual(['Chicken Curry'])
  })

  it('ANDs values within a group and across groups', () => {
    expect(filterComponents(fixtures, '', { 1: [1, 4] }).map(c => c.name)).toEqual(['Methi Subzi'])
    expect(filterComponents(fixtures, '', { 1: [1], 2: [2] }).map(c => c.name)).toEqual(['Dal Tadka', 'Dal Makhani', 'Methi Subzi'])
    expect(filterComponents(fixtures, '', { 1: [1], 9: [1] }).map(c => c.name)).toEqual(['Dal Makhani'])
  })

  it('drops a dish with no tags once any value is active', () => {
    expect(filterComponents(fixtures, '', { 1: [1] }).map(c => c.name)).not.toContain('No Tags')
  })

  it('returns empty array for no matches', () => {
    expect(filterComponents(fixtures, 'xyznonexistent', {})).toHaveLength(0)
  })

  it('combines search text with tag filters', () => {
    expect(filterComponents(fixtures, 'dal', { 9: [1] }).map(c => c.name)).toEqual(['Dal Makhani'])
  })
})
