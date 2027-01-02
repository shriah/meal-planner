// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { PlanComponentRow } from './PlanComponentRow'
import type { DishLocks } from '@/types/plan'

// Mock usePlanStore - returns selected value from mock state
const mockSetLock = vi.fn()
let mockLocks: DishLocks = {}

vi.mock('@/stores/plan-store', () => ({
  usePlanStore: vi.fn((selector) => selector({ locks: mockLocks, setLock: mockSetLock })),
}))

describe('PlanComponentRow', () => {
  beforeEach(() => {
    mockLocks = {}
    mockSetLock.mockClear()
  })

  afterEach(() => {
    cleanup()
  })

  it('shows an open lock named for the dish when it is not locked', () => {
    render(<PlanComponentRow meal="monday-lunch" slot="lunch" dishId={1} name="Rice" onPickerOpen={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Lock Rice' })).toBeTruthy()
  })

  it('shows a closed lock when this dish of the meal is locked', () => {
    mockLocks = { 'monday-lunch': [1] }
    render(<PlanComponentRow meal="monday-lunch" slot="lunch" dishId={1} name="Rice" onPickerOpen={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Unlock Rice' })).toBeTruthy()
  })

  it('reads the lock of its own dish only', () => {
    mockLocks = { 'monday-lunch': [5], 'tuesday-lunch': [6] }
    render(<PlanComponentRow meal="monday-lunch" slot="lunch" dishId={6} name="Pickle" onPickerOpen={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Lock Pickle' })).toBeTruthy()
  })

  it('locks its dish in its meal', () => {
    render(<PlanComponentRow meal="tuesday-dinner" slot="dinner" dishId={7} name="Dal" onPickerOpen={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Lock Dal' }))
    expect(mockSetLock).toHaveBeenCalledWith('tuesday-dinner', 7, true)
  })

  it('unlocks a locked dish', () => {
    mockLocks = { 'tuesday-dinner': [7] }
    render(<PlanComponentRow meal="tuesday-dinner" slot="dinner" dishId={7} name="Dal" onPickerOpen={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Dal' }))
    expect(mockSetLock).toHaveBeenCalledWith('tuesday-dinner', 7, false)
  })

  it('opens the picker to swap the dish, but not while it is locked', () => {
    const onPickerOpen = vi.fn()
    render(<PlanComponentRow meal="monday-lunch" slot="lunch" dishId={3} name="Aloo Gobi" onPickerOpen={onPickerOpen} />)
    fireEvent.click(screen.getByText('Aloo Gobi'))
    expect(onPickerOpen).toHaveBeenCalledTimes(1)
    cleanup()
    mockLocks = { 'monday-lunch': [3] }
    render(<PlanComponentRow meal="monday-lunch" slot="lunch" dishId={3} name="Aloo Gobi" onPickerOpen={onPickerOpen} />)
    fireEvent.click(screen.getByText('Aloo Gobi'))
    expect(onPickerOpen).toHaveBeenCalledTimes(1)
  })

  it('shows who a paired dish is served with', () => {
    render(<PlanComponentRow meal="monday-lunch" slot="lunch" dishId={2} name="Sambar" pairedWith="Pongal" onPickerOpen={vi.fn()} />)
    expect(screen.getByText('with Pongal')).toBeTruthy()
  })

  it('shows no pairing note without pairedWith', () => {
    render(<PlanComponentRow meal="monday-lunch" slot="lunch" dishId={2} name="Sambar" onPickerOpen={vi.fn()} />)
    expect(screen.queryByText(/^with /)).toBeNull()
  })
})
