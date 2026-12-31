// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useThisWeek } from './this-week'

describe('useThisWeek', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('moves to the new week when a tab left open is returned to', () => {
    vi.setSystemTime(new Date(2026, 2, 22, 23, 0)) // Sunday
    const { result } = renderHook(() => useThisWeek())
    expect(result.current).toBe('2026-03-16')

    vi.setSystemTime(new Date(2026, 2, 23, 8, 0)) // Monday
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(result.current).toBe('2026-03-23')
  })
})
