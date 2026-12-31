import { useLiveQuery } from 'dexie-react-hooks'
import { getAllComponents } from '@/services/food-db'
import { getIngredients, getShoppingList, getShownPlan } from '@/services/shopping-db'
import { buildShoppingList, type ShoppingList } from '@/services/shopping-list'

/** A week's shopping list, live; undefined until that week has been read (never the week shown before it). */
export function useShoppingList(weekStart: string): ShoppingList | undefined {
  const found = useLiveQuery(async () => {
    const [plan, dishes, ingredients, list] = await Promise.all([
      getShownPlan(weekStart), getAllComponents(), getIngredients(), getShoppingList(weekStart),
    ])
    return { weekStart, list: buildShoppingList({ plan, dishes, ingredients, list }) }
  }, [weekStart])
  return found?.weekStart === weekStart ? found.list : undefined
}
