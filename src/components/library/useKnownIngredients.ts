import { useLiveQuery } from 'dexie-react-hooks'
import { uniqueIngredients } from '@/lib/ingredients'
import { getIngredients } from '@/services/shopping-db'
import type { ComponentRecord } from '@/types/component'

/** Every ingredient name in use, once each: the stored ingredients (their spelling first) and what the dishes name. */
export function useKnownIngredients(dishes: readonly ComponentRecord[]): string[] {
  const stored = useLiveQuery(getIngredients, [], [])
  return uniqueIngredients([...stored.map((i) => i.name), ...dishes.flatMap((d) => d.ingredients ?? [])])
}
