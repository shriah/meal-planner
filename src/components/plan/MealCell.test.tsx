// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { MealCell } from './MealCell'
import { usePlanStore } from '@/stores/plan-store'
import type { ComponentRecord } from '@/types/component'
import type { MealKey, PlanSlot } from '@/types/plan'
import { is } from '@/planner'
import { singleParts, type RuleRecord } from '@/rules'

// The real store: locking a dish here is what the board stores.
vi.mock('@/services/plan-db', () => ({ saveWeekPlan: vi.fn(), getWeekPlan: vi.fn() }))

const PARTS = [
  { id: 1, name: 'Base' }, { id: 2, name: 'Curry' }, { id: 3, name: 'Subzi' }, { id: 4, name: 'Extras' }, { id: 5, name: 'Dessert' },
]
const names: Record<number, string> = { 10: 'Rice', 20: 'Dal', 40: 'Papad', 41: 'Pickle', 50: 'Kheer', 90: 'Old pudding' }
const componentsMap = new Map(Object.entries(names).map(([id, name]) => [Number(id), { id: Number(id), name } as ComponentRecord]))

/** Monday lunch: Rice, Dal, no subzi, two extras and no dessert. */
const lunch = (extra: Record<number, number[]> = {}): PlanSlot =>
  ({ day: 'monday', meal_slot: 'lunch', parts: { 1: [10], 2: [20], 3: [], 4: [40, 41], ...extra } })

/** `null` renders a week that cannot change (no picker). */
function renderCell(planSlot: PlanSlot, picker: ((part: number, replacing?: number) => void) | null = vi.fn(), single?: ReadonlySet<number>) {
  const onPickerOpen = picker ?? undefined
  usePlanStore.setState({ plan: { slots: [planSlot] } })
  return render(
    <MealCell day="monday" slot="lunch" planSlot={planSlot} parts={PARTS} componentsMap={componentsMap} problems={[]} onPickerOpen={onPickerOpen} single={single} />,
  )
}

describe('MealCell', () => {
  beforeEach(() => usePlanStore.setState({ locks: {} }))
  afterEach(() => cleanup())

  it('shows one labelled row per part, in part order, with "—" for an empty part', () => {
    renderCell(lunch())
    const rows = screen.getAllByRole('group')
    expect(rows.map(r => r.getAttribute('aria-label'))).toEqual(['Base', 'Curry', 'Subzi', 'Extras', 'Dessert'])
    expect(within(rows[0]).getByText('Rice')).toBeTruthy()
    expect(within(rows[2]).getByText('—')).toBeTruthy()
    expect(within(rows[4]).getByText('—')).toBeTruthy()
  })

  it('gives each of two extras its own lock, and an empty part none', () => {
    renderCell(lunch())
    const extras = screen.getByRole('group', { name: 'Extras' })
    expect(within(extras).getAllByRole('button', { name: /^Lock / }).map(b => b.getAttribute('aria-label'))).toEqual(['Lock Papad', 'Lock Pickle'])
    expect(within(screen.getByRole('group', { name: 'Subzi' })).queryByRole('button', { name: /^Lock / })).toBeNull()
  })

  it('locking one extra locks that dish alone', () => {
    renderCell(lunch())
    fireEvent.click(screen.getByRole('button', { name: 'Lock Pickle' }))
    expect(usePlanStore.getState().locks).toEqual({ 'monday-lunch': [41] })
    expect(screen.getByRole('button', { name: 'Unlock Pickle' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Lock Papad' })).toBeTruthy()
  })

  it('shows dishes of a part not in the list under "Other", with no lock, swap or add', () => {
    const onPickerOpen = vi.fn()
    renderCell(lunch({ 77: [90] }), onPickerOpen)
    const other = screen.getByRole('group', { name: 'Other' })
    expect(within(other).getByText('Old pudding')).toBeTruthy()
    expect(within(other).queryAllByRole('button')).toEqual([])
    fireEvent.click(within(other).getByText('Old pudding'))
    expect(onPickerOpen).not.toHaveBeenCalled()
  })

  it('"Add" on a part opens the picker for that part with nothing to replace', () => {
    const onPickerOpen = vi.fn()
    renderCell(lunch(), onPickerOpen)
    fireEvent.click(screen.getByRole('button', { name: 'Add Dessert' }))
    expect(onPickerOpen).toHaveBeenCalledWith(5)
  })

  it('a dish opens the picker for its part, to replace it', () => {
    const onPickerOpen = vi.fn()
    renderCell(lunch(), onPickerOpen)
    fireEvent.click(screen.getByText('Pickle'))
    expect(onPickerOpen).toHaveBeenCalledWith(4, 41)
  })

  it('offers no add on the first part while it holds its dish', () => {
    renderCell(lunch())
    expect(screen.queryByRole('button', { name: 'Add Base' })).toBeNull()
    cleanup()
    renderCell(lunch({ 1: [] }))
    expect(screen.getByRole('button', { name: 'Add Base' })).toBeTruthy()
  })

  it('offers no add on a part capped at one dish while it holds its dish, and offers it once the cap is gone', () => {
    const cap = { id: 1, name: 'At most one Curry per meal', enabled: true, created_at: '', spec: { template: 'limit', params: { match: is('part', 2), per: 'meal', max: 1, strength: 'must' } } } as RuleRecord
    const parts = PARTS.map(p => ({ ...p, varied: true }))
    renderCell(lunch(), vi.fn(), singleParts(parts, [cap]))
    expect(screen.queryByRole('button', { name: 'Add Curry' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Add Extras' })).toBeTruthy()
    cleanup()
    renderCell(lunch({ 2: [] }), vi.fn(), singleParts(parts, [cap]))
    expect(screen.getByRole('button', { name: 'Add Curry' })).toBeTruthy()
    cleanup()
    renderCell(lunch(), vi.fn(), singleParts(parts, []))
    expect(screen.getByRole('button', { name: 'Add Curry' })).toBeTruthy()
  })

  it('offers no add or swap on a week that cannot change', () => {
    renderCell(lunch(), null)
    expect(screen.queryByRole('button', { name: /^Add / })).toBeNull()
    expect(screen.getByText('Rice').getAttribute('role')).toBeNull()
  })
})

describe('a skipped meal', () => {
  const skipped: PlanSlot = { day: 'monday', meal_slot: 'lunch', parts: { 1: [], 2: [], 3: [], 4: [] }, skipped: true, skippedBy: 3 }
  const cell = (planSlot: PlanSlot, change: boolean) => render(
    <MealCell day="monday" slot="lunch" planSlot={planSlot} parts={PARTS} componentsMap={componentsMap} problems={[]} skipRule="No weekday lunch" onPickerOpen={change ? vi.fn() : undefined} />,
  )
  const original = { skipMeal: usePlanStore.getState().skipMeal, planMeal: usePlanStore.getState().planMeal }
  beforeEach(() => usePlanStore.setState({ locks: {}, isGenerating: false }))
  afterEach(() => { cleanup(); usePlanStore.setState(original) })

  it('says so with the rule, shows no part rows, and can be planned', async () => {
    const planMeal = vi.fn().mockResolvedValue(undefined)
    usePlanStore.setState({ planMeal })
    cell(skipped, true)
    expect(screen.getByText('Skipped')).toBeTruthy()
    expect(screen.getByText('No weekday lunch')).toBeTruthy()
    expect(screen.queryAllByRole('group')).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Plan Monday lunch' }))
    expect(planMeal).toHaveBeenCalledWith('monday-lunch')
    await screen.findByText('Plan this meal')
  })

  it('a planned meal offers Skip', () => {
    const skipMeal = vi.fn().mockResolvedValue(undefined)
    usePlanStore.setState({ skipMeal })
    cell(lunch(), true)
    fireEvent.click(screen.getByRole('button', { name: 'Skip Monday lunch' }))
    expect(skipMeal).toHaveBeenCalledWith('monday-lunch')
  })

  it('offers neither on a week that cannot change', () => {
    cell(skipped, false)
    expect(screen.queryByRole('button')).toBeNull()
    cleanup()
    cell(lunch(), false)
    expect(screen.queryByRole('button', { name: /^Skip/ })).toBeNull()
  })
})

describe('leftovers', () => {
  const removeLeftover = usePlanStore.getState().removeLeftover
  const cell = (planSlot: PlanSlot, change = true, againAt?: (id: number) => MealKey[]) => {
    const onHaveAgain = vi.fn()
    const { day, meal_slot } = planSlot
    render(<MealCell day={day} slot={meal_slot} planSlot={planSlot} parts={PARTS} componentsMap={componentsMap} problems={[]} againAt={againAt}
      onPickerOpen={change ? vi.fn() : undefined} onHaveAgain={change ? onHaveAgain : undefined} />)
    return onHaveAgain
  }
  const LEFT = { 20: 'monday-breakfast' } as const
  beforeEach(() => usePlanStore.setState({ locks: {}, isGenerating: false }))
  afterEach(() => { cleanup(); usePlanStore.setState({ removeLeftover }) })

  it('every dish can be had again, and says where it is', () => {
    const onHaveAgain = cell(lunch(), true, id => (id === 20 ? ['monday-dinner', 'tuesday-lunch'] : []))
    expect(screen.getByText('Again Mon dinner, Tue lunch')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Have Dal again' }))
    expect(onHaveAgain).toHaveBeenCalledWith(20)
  })

  it('a leftover names the meal it was cooked for and has Remove in place of its lock', () => {
    const remove = vi.fn()
    usePlanStore.setState({ removeLeftover: remove })
    cell({ ...lunch(), leftovers: LEFT })
    const curry = within(screen.getByRole('group', { name: 'Curry' }))
    expect(curry.getByText('Left over from Mon breakfast')).toBeTruthy()
    expect(curry.queryByRole('button', { name: /^(Lock|Have) / })).toBeNull()
    fireEvent.click(curry.getByRole('button', { name: 'Remove leftover Dal from Monday lunch' }))
    expect(remove).toHaveBeenCalledWith('monday-lunch', 20)
  })

  it("offers nothing for the week's last meal, a removed dish, or a week that cannot change", () => {
    cell({ ...lunch(), day: 'sunday', meal_slot: 'dinner' })
    expect(screen.queryByRole('button', { name: / again$/ })).toBeNull()
    cleanup()
    cell(lunch({ 2: [999] }))
    expect(screen.queryByRole('button', { name: 'Have Removed dish again' })).toBeNull()
    cleanup()
    cell({ ...lunch(), leftovers: LEFT }, false)
    expect(screen.getByText('Left over from Mon breakfast')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /again$|^Remove/ })).toBeNull()
  })
})
