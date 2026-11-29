import type { ComponentRecord } from '@/types/component'

/** Dishes whose name contains `searchText` and that carry every active value: `active` is value ids by tag group id. */
export function filterComponents(
  components: ComponentRecord[],
  searchText: string,
  active: Readonly<Record<number, readonly number[]>>,
): ComponentRecord[] {
  const wanted = Object.entries(active).filter(([, values]) => values.length > 0)
  return components.filter(c => {
    const nameMatch = searchText === '' || c.name.toLowerCase().includes(searchText.toLowerCase())
    const tagMatch = wanted.every(([group, values]) => values.every(v => c.tags?.[Number(group)]?.includes(v)))
    return nameMatch && tagMatch
  })
}
