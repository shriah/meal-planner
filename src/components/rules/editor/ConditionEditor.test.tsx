/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest'
import { useState } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { is, not, oneOf, TRUE, type Matcher } from '@/planner'
import { describeMatcher, libraryNames } from '@/rules'
import type { TagGroupRecord } from '@/types/tags'
import type { PartRecord } from '@/types/part'
import type { ComponentRecord } from '@/types/component'
import { ConditionEditor, type EditorData } from './ConditionEditor'

afterEach(() => cleanup())

const PARTS: PartRecord[] = [{ id: 1, name: 'Main', position: 0, varied: true, created_at: '' }, { id: 3, name: 'Side', position: 1, varied: true, created_at: '' }]
const TAG_GROUPS: TagGroupRecord[] = [
  { id: 2, name: 'Protein', position: 0, multiple: false, legacy: 'protein', values: [{ id: 5, name: 'fish' }], created_at: '' },
  { id: 6, name: 'Spice level', position: 1, multiple: false, values: [{ id: 1, name: 'Mild' }, { id: 2, name: 'Hot' }], created_at: '' },
]
const DATA: EditorData = {
  components: [], parts: PARTS, categories: [], tagGroups: TAG_GROUPS,
  names: libraryNames({ dishes: [], categories: [], parts: PARTS, tagGroups: TAG_GROUPS }),
}

/** The editor over a matcher it owns, as a rule form holds it; `seen` records every matcher it hands back. */
function renderEditor(initial: Matcher = TRUE, data: EditorData = DATA) {
  const seen: Matcher[] = []
  function Host() {
    const [value, setValue] = useState(initial)
    return (
      <>
        <ConditionEditor label="Match" value={value} onChange={(m) => { seen.push(m); setValue(m) }} data={data} />
        <p data-testid="reads">{describeMatcher(value, data.names)}</p>
      </>
    )
  }
  render(<Host />)
  return { last: () => seen[seen.length - 1] }
}

async function choose(trigger: HTMLElement, option: string) {
  await userEvent.click(trigger)
  await userEvent.click(await screen.findByRole('option', { name: option }))
}

describe('ConditionEditor tags', () => {
  it('builds "Spice level is Hot" by picking a group, then a value', async () => {
    const editor = renderEditor()
    await userEvent.click(screen.getByRole('button', { name: /Add condition/ }))
    await choose(screen.getByRole('combobox', { name: 'Condition 1 field' }), 'Tag')
    expect(screen.queryByRole('combobox', { name: 'Add spice level' })).not.toBeInTheDocument()
    await choose(screen.getByRole('combobox', { name: 'Condition 1 tag group' }), 'Spice level')
    await choose(await screen.findByRole('combobox', { name: 'Add spice level' }), 'Hot')

    expect(editor.last()).toEqual(is('tags', '6:2'))
    expect(screen.getByTestId('reads')).toHaveTextContent('dishes whose Spice level is Hot')
  })

  it('adds a second value of the group as "any of", and reads "is not"', async () => {
    const editor = renderEditor(is('tags', '6:2'))
    expect(screen.getByRole('combobox', { name: 'Condition 1 tag group' })).toHaveTextContent('Spice level')
    await choose(screen.getByRole('combobox', { name: 'Add spice level' }), 'Mild')
    expect(editor.last()).toEqual(oneOf('tags', ['6:2', '6:1']))

    await choose(screen.getByRole('combobox', { name: 'Condition 1 operator' }), 'is not')
    expect(editor.last()).toEqual(not(oneOf('tags', ['6:2', '6:1'])))
    expect(screen.getByTestId('reads')).toHaveTextContent('dishes whose Spice level is not Hot or Mild')
  })

  it('clears the values when the group changes, so a condition never mixes groups', async () => {
    const editor = renderEditor(is('tags', '6:2'))
    await choose(screen.getByRole('combobox', { name: 'Condition 1 tag group' }), 'Protein')
    expect(editor.last()).toEqual(oneOf('tags', []))
    expect(screen.getByRole('combobox', { name: 'Condition 1 tag group' })).toHaveTextContent('Protein')
    await choose(await screen.findByRole('combobox', { name: 'Add protein' }), 'fish')
    expect(editor.last()).toEqual(is('tags', '2:5'))
  })

  it('keeps the group when its last value is removed', async () => {
    const editor = renderEditor(is('tags', '6:2'))
    await userEvent.click(screen.getByRole('button', { name: 'Remove Hot' }))
    expect(editor.last()).toEqual(oneOf('tags', []))
    expect(screen.getByRole('combobox', { name: 'Condition 1 tag group' })).toHaveTextContent('Spice level')
    expect(screen.getByRole('combobox', { name: 'Add spice level' })).toBeInTheDocument()
  })

  it('opens a stored rule on the old protein field and describes it as before', () => {
    renderEditor(is('protein_tag', 'fish'))
    expect(screen.queryByText(/too complex to edit here/)).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Condition 1 field' })).toHaveTextContent('Protein')
    expect(screen.getByText('fish')).toBeInTheDocument()
    expect(screen.getByTestId('reads')).toHaveTextContent('dishes with fish')
  })

  it('does not offer the old tag fields for a new condition', async () => {
    renderEditor()
    await userEvent.click(screen.getByRole('button', { name: /Add condition/ }))
    await userEvent.click(screen.getByRole('combobox', { name: 'Condition 1 field' }))
    const offered = (await screen.findAllByRole('option')).map((o) => o.textContent)
    expect(offered).toEqual(['Part', 'Dish', 'Category', 'Tag', 'Frequency'])
  })
})

describe('ConditionEditor old category fields', () => {
  // A stored rule on base_category_id or extra_category_id offers the categories of the starting Base or Extras part,
  // found by its marker (until v29 they were found by the categories' stored kind).
  const parts: PartRecord[] = [
    { id: 1, name: 'Mains', position: 0, varied: true, legacy: 'base', created_at: '' },
    { id: 2, name: 'Curry', position: 1, varied: true, legacy: 'curry', created_at: '' },
    { id: 4, name: 'Extras', position: 3, varied: true, legacy: 'extra', created_at: '' },
    { id: 5, name: 'Dessert', position: 4, varied: false, created_at: '' },
  ]
  const categories = [
    { id: 11, name: 'Tiffin', part_id: 1, created_at: '' }, { id: 10, name: 'Rice-based', part_id: 1, created_at: '' },
    { id: 20, name: 'Liquid', part_id: 4, created_at: '' }, { id: 30, name: 'Lentil', part_id: 2, created_at: '' },
    { id: 40, name: 'Cold', part_id: 5, created_at: '' },
  ]
  const data: EditorData = { ...DATA, parts, categories, names: libraryNames({ dishes: [], categories, parts, tagGroups: TAG_GROUPS }) }
  const offered = async (label: string) => {
    await userEvent.click(screen.getByRole('combobox', { name: label }))
    return (await screen.findAllByRole('option')).map((o) => o.textContent)
  }

  it('offers the Base part\'s categories, by name, for a base category condition', async () => {
    renderEditor(is('base_category_id', 10), data)
    expect(await offered('Add base category')).toEqual(['Tiffin'])
  })

  it('offers the Extras part\'s categories for an extra category condition', async () => {
    renderEditor(is('extra_category_id', 99), data)
    expect(await offered('Add extra category')).toEqual(['Liquid'])
  })
})

describe('ConditionEditor dishes', () => {
  it('labels a dish by the part it is in, by name', () => {
    // A converted Curry part renamed "Gravy", and a user part "Dessert".
    const parts: PartRecord[] = [
      { id: 1, name: 'Base', position: 0, varied: true, legacy: 'base', created_at: '' },
      { id: 2, name: 'Gravy', position: 1, varied: true, legacy: 'curry', created_at: '' },
      { id: 3, name: 'Subzi', position: 2, varied: true, legacy: 'subzi', created_at: '' },
      { id: 4, name: 'Extras', position: 3, varied: true, legacy: 'extra', created_at: '' },
      { id: 5, name: 'Dessert', position: 4, varied: false, created_at: '' },
    ]
    const dish = (id: number, name: string, over: object) => ({ id, name, tags: {}, created_at: '', ...over }) as ComponentRecord
    const components = [dish(1, 'Kheer', { part_id: 5 }), dish(2, 'Fish Curry', { part_id: 2 }), dish(3, 'Old Dal', { part_id: 2 })]
    const data: EditorData = { ...DATA, components, parts, names: libraryNames({ dishes: components, categories: [], parts, tagGroups: TAG_GROUPS }) }
    renderEditor(oneOf('id', [1, 2, 3]), data)
    expect(screen.getByText('Kheer (Dessert)')).toBeInTheDocument()
    expect(screen.getByText('Fish Curry (Gravy)')).toBeInTheDocument()
    expect(screen.getByText('Old Dal (Gravy)')).toBeInTheDocument()
  })
})
