// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MealPickerSheet } from './MealPickerSheet'
import { ShareLibraryLookup, type LibraryLookup } from '@/components/library/LibraryLookup'
import type { ComponentRecord } from '@/types/component'

const mockSwapDish = vi.fn()
const mockGetComponentsByPart = vi.fn<(part: number) => ComponentRecord[]>()
const mockFilterComponents = vi.fn((...args: unknown[]) => args[0])
const mockSlotConflicts = vi.fn<(...args: unknown[]) => Map<number, { level: string; reason: string; message: string }[]>>(() => new Map())
const plan = { slots: [] }
// Base 1, Curry 2, Subzi 3, Extras 4 and Dessert 5, in meal order.
const PARTS = ['Base', 'Curry', 'Subzi', 'Extras', 'Dessert'].map((name, i) => ({ id: i + 1, name, position: i, varied: true, created_at: '' }))
const planningInput = { library: [], categories: [], rules: [], parts: PARTS }
// Tag groups: Diet (values Veg 1, Non-veg 2) and Region (South 3).
const TAG_GROUPS = [
  { id: 7, name: 'Diet', position: 0, multiple: true, values: [{ id: 1, name: 'Veg' }, { id: 2, name: 'Non-veg' }], created_at: '' },
  { id: 8, name: 'Region', position: 1, multiple: true, values: [{ id: 3, name: 'South' }], created_at: '' },
]
const LOADED = { dishes: [], baseCategories: [], extraCategories: [], categories: [], rules: [], parts: PARTS, tagGroups: TAG_GROUPS, loaded: true } as LibraryLookup
const LOADING = { ...LOADED, parts: [], tagGroups: [], loaded: false } as LibraryLookup

vi.mock('@/stores/plan-store', () => ({
  usePlanStore: vi.fn((selector) => selector({ swapDish: mockSwapDish, plan })),
}))

vi.mock('@/services/planning', () => ({
  loadPlanningInput: () => planningInput,
}))

vi.mock('@/services/plan-generation', () => ({
  slotConflicts: (...args: unknown[]) => mockSlotConflicts(...args),
}))

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: vi.fn((query) => query()),
}))

vi.mock('@/services/food-db', () => ({
  getComponentsByPart: (partId: number) => mockGetComponentsByPart(partId),
}))

vi.mock('@/lib/filter-components', () => ({
  filterComponents: (...args: unknown[]) => mockFilterComponents(...args),
}))

const dish = (id: number, name: string, part_id: number, tags: Record<number, number[]> = {}) =>
  ({ id, name, part_id, tags, dietary_tags: [], regional_tags: [], occasion_tags: [], created_at: '' }) as unknown as ComponentRecord

const curries = [dish(1, 'Chicken Curry', 2, { 7: [2] }), dish(2, 'Dal Makhani', 2, { 7: [1], 8: [3] }), dish(3, 'Legacy Curry', 2)]
const desserts = [dish(50, 'Kheer', 5, { 7: [1] })]

const defaultProps = {
  open: true,
  onOpenChange: vi.fn(),
  day: 'monday' as const,
  slot: 'lunch' as const,
  part: 2,
  replacing: 20,
}

function renderPicker(props: Partial<typeof defaultProps> & { replacing?: number } = {}, lookup = LOADED) {
  return render(
    <ShareLibraryLookup value={lookup}>
      <MealPickerSheet {...defaultProps} {...props} />
    </ShareLibraryLookup>,
  )
}

describe('MealPickerSheet', () => {
  beforeEach(() => {
    mockSwapDish.mockClear()
    mockGetComponentsByPart.mockReset()
    mockFilterComponents.mockClear()
    mockSlotConflicts.mockReset()
    mockSlotConflicts.mockImplementation(() => new Map())
    defaultProps.onOpenChange = vi.fn()
    mockGetComponentsByPart.mockImplementation((part) => (part === 2 ? curries : part === 5 ? desserts : []))
  })

  afterEach(() => {
    cleanup()
  })

  it('is titled with the part name', () => {
    renderPicker()
    expect(screen.getByRole('heading', { name: 'Curry' })).toBeTruthy()
    expect(screen.getByText('Pick a dish to swap in.')).toBeTruthy()
  })

  it('opened before the parts load, it names the part once they have', () => {
    const { rerender } = renderPicker({}, LOADING)
    expect(screen.getByRole('heading', { name: 'Pick a dish' })).toBeTruthy()
    rerender(
      <ShareLibraryLookup value={LOADED}>
        <MealPickerSheet {...defaultProps} />
      </ShareLibraryLookup>,
    )
    expect(screen.getByRole('heading', { name: 'Curry' })).toBeTruthy()
    expect(screen.getAllByText('Veg').length).toBeGreaterThan(0)
  })

  it('opened for Dessert with nothing to replace, offers Dessert dishes only, to add', () => {
    renderPicker({ part: 5, replacing: undefined })
    expect(mockGetComponentsByPart).toHaveBeenCalledWith(5)
    expect(screen.getByRole('heading', { name: 'Dessert' })).toBeTruthy()
    expect(screen.getByText('Pick a dish to add.')).toBeTruthy()
    expect(screen.getByText('Kheer')).toBeTruthy()
    expect(screen.queryByText('Dal Makhani')).toBeNull()
    fireEvent.click(screen.getByText('Kheer'))
    expect(mockSwapDish).toHaveBeenCalledWith('monday-lunch', 5, 50, undefined)
  })

  it('shows each dish\'s tags by group, read from the lookup', () => {
    renderPicker()
    const dal = screen.getByText('Dal Makhani').closest('button')!
    expect([...dal.querySelectorAll('[data-slot="badge"]')].map(b => b.textContent)).toEqual(['Veg', 'South'])
    const chicken = screen.getByText('Chicken Curry').closest('button')!
    expect([...chicken.querySelectorAll('[data-slot="badge"]')].map(b => b.textContent)).toEqual(['Non-veg'])
  })

  it('renders search input for filtering components', () => {
    renderPicker()
    expect(screen.getByPlaceholderText(/search/i)).toBeTruthy()
  })

  it('renders a filter chip for every value of every tag group, once the groups have loaded', () => {
    const { rerender } = renderPicker({}, LOADING)
    expect(screen.queryByRole('group', { name: 'Diet' })).toBeNull()
    rerender(
      <ShareLibraryLookup value={LOADED}>
        <MealPickerSheet {...defaultProps} />
      </ShareLibraryLookup>,
    )
    const diet = within(screen.getByRole('group', { name: 'Diet' }))
    expect(diet.getByRole('button', { name: 'Veg' })).toBeTruthy()
    expect(diet.getByRole('button', { name: 'Non-veg' })).toBeTruthy()
    expect(within(screen.getByRole('group', { name: 'Region' })).getByRole('button', { name: 'South' })).toBeTruthy()
  })

  it('filters by the tag values chosen, by group and value id, and clears them on a pick', () => {
    renderPicker()
    mockFilterComponents.mockClear()
    fireEvent.click(within(screen.getByRole('group', { name: 'Diet' })).getByRole('button', { name: 'Veg' }))
    expect(mockFilterComponents).toHaveBeenLastCalledWith(curries, '', { 7: [1] })
    fireEvent.click(within(screen.getByRole('group', { name: 'Region' })).getByRole('button', { name: 'South' }))
    expect(mockFilterComponents).toHaveBeenLastCalledWith(curries, '', { 7: [1], 8: [3] })
    fireEvent.click(within(screen.getByRole('group', { name: 'Diet' })).getByRole('button', { name: 'Veg' }))
    expect(mockFilterComponents).toHaveBeenLastCalledWith(curries, '', { 7: [], 8: [3] })
  })

  it('swaps the picked dish in place of the one it replaces, and closes', () => {
    const onOpenChange = vi.fn()
    renderPicker({ onOpenChange })
    fireEvent.click(screen.getByText('Chicken Curry'))
    expect(mockSwapDish).toHaveBeenCalledWith('monday-lunch', 2, 1, 20)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('asks the planner which choices break a rule in this part of the current plan', () => {
    renderPicker()
    expect(mockSlotConflicts).toHaveBeenCalledWith(planningInput, plan, 'monday', 'lunch', 2, [1, 2, 3], 20)
  })

  it('groups choices that fit the rules apart from overrides, showing what each override breaks', () => {
    mockSlotConflicts.mockImplementation(() => new Map([[1, [
      { level: 'hard', reason: 'Chicken Curry only with bread-based bases', message: 'Chicken Curry only with bread-based bases — Monday lunch' },
    ]]]))

    renderPicker()

    expect(screen.getByText('Fits your rules')).toBeTruthy()
    expect(screen.getByText('Breaks a rule')).toBeTruthy()
    expect(screen.getByText('Dal Makhani')).toBeTruthy()
    // The reason is shown without where: the picker is already on that meal.
    expect(screen.getByText('Chicken Curry only with bread-based bases')).toBeTruthy()
    expect(screen.queryByText(/Monday lunch/)).toBeNull()

    fireEvent.click(screen.getByText('Chicken Curry'))

    expect(mockSwapDish).toHaveBeenCalledWith('monday-lunch', 2, 1, 20)
  })

  it('collapses to one flat list when every choice breaks a rule', () => {
    mockSlotConflicts.mockImplementation(() => new Map([1, 2, 3].map((id) => [id, [{ level: 'hard', reason: 'x', message: 'x' }]])))

    renderPicker()

    expect(screen.queryByText('Fits your rules')).toBeNull()
    expect(screen.queryByText('Breaks a rule')).toBeNull()
    expect(screen.getByText('Chicken Curry')).toBeTruthy()
    expect(screen.getByText('Dal Makhani')).toBeTruthy()
  })

  it('checks no rules for a part the planner does not know', () => {
    renderPicker({ part: 99 })
    expect(mockSlotConflicts).not.toHaveBeenCalled()
  })
})
