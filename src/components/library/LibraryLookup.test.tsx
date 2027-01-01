/** @vitest-environment happy-dom */
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { ensurePartsAndTagGroups } from '@/test/parts-store'
import { LibraryLookupProvider, linkNames, useLibraryLookup, type LibraryLookup } from './LibraryLookup'

describe('linkNames', () => {
  it('finds dishes, categories of every part and parts by id, and the first part', () => {
    const lookup = {
      dishes: [{ id: 1, name: 'Idli' }],
      categories: [
        { id: 2, name: 'Rice-based', part_id: 5 },
        { id: 3, name: 'Soup', part_id: 4 },
        { id: 6, name: 'lentil', part_id: 7 },
      ],
      rules: [],
      parts: [{ id: 5, name: 'Base', legacy: 'base' }, { id: 7, name: 'Curry', legacy: 'curry' }, { id: 4, name: 'Extras', legacy: 'extra' }],
      loaded: true,
    } as unknown as LibraryLookup
    const names = linkNames(lookup)
    expect(names.component?.(1)).toBe('Idli')
    expect(names.baseCategory?.(2)).toBe('Rice-based')
    expect(names.extraCategory?.(3)).toBe('Soup')
    expect(names.category?.(6)).toBe('lentil')
    expect(names.categoryPart?.(3)).toBe(4)
    // The curry types (the starting Curry part's categories, by its marker) read before the noun ("lentil curries"); other categories do not.
    expect(names.categoryIsType?.(6)).toBe(true)
    expect(names.categoryIsType?.(2)).toBe(false)
    expect(names.part?.(4)).toBe('Extras')
    expect(names.firstPart).toBe(5)
    expect(names.component?.(9)).toBeUndefined()
  })
})

describe('useLibraryLookup', () => {
  it('holds the tag groups in order once loaded, under a provider and on its own', async () => {
    const { tagGroups } = await ensurePartsAndTagGroups()
    const wrapper = ({ children }: { children: ReactNode }) => <LibraryLookupProvider>{children}</LibraryLookupProvider>
    for (const options of [{ wrapper }, {}]) {
      const { result, unmount } = renderHook(() => useLibraryLookup(), options)
      await waitFor(() => expect(result.current.loaded).toBe(true))
      expect(result.current.tagGroups.map((g) => g.id)).toEqual(tagGroups.map((g) => g.id))
      expect(result.current.tagGroups.map((g) => g.legacy)).toEqual(['dietary', 'protein', 'regional', 'occasion'])
      unmount()
    }
  })
})
