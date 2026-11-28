// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { DayColumnHeader } from './DayColumnHeader'
import { usePlanStore } from '@/stores/plan-store'
import type { WeeklyPlan } from '@/types/plan'

vi.mock('@/services/plan-db', () => ({ saveWeekPlan: vi.fn(), getActivePlan: vi.fn(), getWeekPlan: vi.fn() }))

// Monday: lunch holds Rice, Dal and two extras; dinner holds Rice, and a dish of a part deleted since (77).
const plan: WeeklyPlan = {
  slots: [
    { day: 'monday', meal_slot: 'lunch', parts: { 1: [10], 2: [20], 3: [], 4: [40, 41] } },
    { day: 'monday', meal_slot: 'dinner', parts: { 1: [10], 77: [90] } },
    { day: 'tuesday', meal_slot: 'lunch', parts: { 1: [11] } },
  ],
}

describe('DayColumnHeader', () => {
  beforeEach(() => usePlanStore.setState({ plan, locks: {} }))
  afterEach(() => cleanup())

  it('Lock Day locks every dish of the day, and then offers Unlock Day', () => {
    render(<DayColumnHeader day="monday" />)
    fireEvent.click(screen.getByRole('button', { name: 'Lock Day' }))
    expect(usePlanStore.getState().locks).toEqual({ 'monday-lunch': [10, 20, 40, 41], 'monday-dinner': [10, 90] })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Day' }))
    expect(usePlanStore.getState().locks).toEqual({})
  })

  it('offers Lock Day while any dish of the day is unlocked', () => {
    usePlanStore.setState({ locks: { 'monday-lunch': [10, 20, 40], 'monday-dinner': [10, 90] } })
    render(<DayColumnHeader day="monday" />)
    expect(screen.getByRole('button', { name: 'Lock Day' })).toBeTruthy()
  })

  it('offers Lock Day on a day with no dish', () => {
    render(<DayColumnHeader day="sunday" />)
    expect(screen.getByRole('button', { name: 'Lock Day' })).toBeTruthy()
  })
})
