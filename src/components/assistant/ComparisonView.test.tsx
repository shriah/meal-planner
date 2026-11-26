// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { ComparisonView } from './ComparisonView'
import type { Comparison } from '@/assistant/types'

afterEach(() => cleanup())

describe('ComparisonView', () => {
  it('lists every part\'s dishes in part order, then dishes of parts deleted since', () => {
    // Dessert (5) is placed before Curry (2); part 77 was deleted.
    const week = { slots: [{ day: 'monday' as const, meal_slot: 'lunch' as const, parts: { 1: [1], 2: [2], 5: [3], 77: [4] } }] }
    const comparison: Comparison = { before: week, after: week, changes: [], identical: true, worse: false, newHardProblems: [] }
    const names = new Map([[1, 'Rice'], [2, 'Dal'], [3, 'Kheer'], [4, 'Old dish']])
    render(<ComparisonView comparison={comparison} names={names} parts={[{ id: 1 }, { id: 5 }, { id: 2 }]} />)
    expect(within(screen.getByRole('table', { name: 'Before' })).getByText('Rice, Kheer, Dal, Old dish')).toBeTruthy()
  })
})
