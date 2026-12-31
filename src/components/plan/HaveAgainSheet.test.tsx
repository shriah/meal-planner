// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { ShareLibraryLookup } from '@/components/library/LibraryLookup'
import { usePlanStore } from '@/stores/plan-store'
import { is } from '@/planner'
import type { RuleRecord } from '@/rules'
import type { ComponentRecord } from '@/types/component'
import type { PlanSlot } from '@/types/plan'
import { TEST_PART_RECORDS } from '@/services/test-input'
import { HaveAgainSheet } from './HaveAgainSheet'

const dish = (id: number, name: string, part_id: number): ComponentRecord => ({ id, name, part_id, tags: {}, created_at: '' })
const cap = { id: 1, name: 'At most one Curry per meal', enabled: true, created_at: '', spec: { template: 'limit', params: { match: is('part', 2), per: 'meal', max: 1 } } } as RuleRecord
const lookup = {
  loaded: true, dishes: [dish(1, 'Rice', 1), dish(20, 'Sambar', 2), dish(21, 'Dal', 2)], parts: TEST_PART_RECORDS, rules: [cap], categories: [], tagGroups: [],
}
const slot = (day: PlanSlot['day'], meal_slot: PlanSlot['meal_slot'], curry: number[], more: Partial<PlanSlot> = {}): PlanSlot =>
  ({ day, meal_slot, parts: { 1: [1], 2: curry, 3: [], 4: [] }, ...more })

describe('HaveAgainSheet', () => {
  const original = usePlanStore.getState().haveAgain
  const haveAgain = vi.fn().mockResolvedValue(undefined)
  const onClose = vi.fn()
  beforeEach(() => {
    usePlanStore.setState({
      haveAgain, isGenerating: false, locks: { 'wednesday-dinner': [21] },
      plan: { slots: [
        slot('monday', 'lunch', [21]), slot('tuesday', 'lunch', [20]), slot('tuesday', 'dinner', [21]), slot('wednesday', 'breakfast', [], { skipped: true }),
        slot('wednesday', 'lunch', []), slot('wednesday', 'dinner', [21]), slot('thursday', 'lunch', [20]), slot('friday', 'lunch', [20], { leftovers: { 20: 'tuesday-lunch' } }),
      ] },
    })
    render(<ShareLibraryLookup value={lookup}><HaveAgainSheet from="tuesday-lunch" dishId={20} onClose={onClose} /></ShareLibraryLookup>)
  })
  afterEach(() => { cleanup(); vi.clearAllMocks(); usePlanStore.setState({ haveAgain: original, plan: null, locks: {} }) })

  it('lists the later meals, nearest first, with what would change or why not', () => {
    expect(screen.getByText('Have Sambar again')).toBeTruthy()
    const meals = within(screen.getByRole('list')).getAllByRole('button') as HTMLButtonElement[]
    expect(meals.map(b => [b.children[0].textContent, b.children[1].textContent, b.disabled])).toEqual([
      ['Tuesday dinner', 'In place of Dal', false],
      ['Wednesday breakfast', 'Skipped', true],
      ['Wednesday lunch', '', false],
      ['Wednesday dinner', 'Dal is locked', true],
      ['Thursday lunch', 'Already planned, becomes a leftover', false],
      ['Friday lunch', 'Already left over here', true],
    ])
  })

  it('one tap plans it there and closes', () => {
    fireEvent.click(screen.getByRole('button', { name: /^Tuesday dinner/ }))
    expect(haveAgain).toHaveBeenCalledWith('tuesday-lunch', 20, 'tuesday-dinner')
    expect(onClose).toHaveBeenCalled()
  })
})
