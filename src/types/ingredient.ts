/** Where an ingredient is found in a shop, in the order the list shows them. */
export const SHOP_GROUPS = [
  { id: 'vegetables', label: 'Vegetables and fruit' },
  { id: 'dairy', label: 'Dairy and eggs' },
  { id: 'meat', label: 'Meat and fish' },
  { id: 'grains', label: 'Lentils, rice and flour' },
  { id: 'groceries', label: 'Spices and groceries' },
  { id: 'other', label: 'Other' },
  { id: 'staples', label: 'Usually at home' },
] as const;
export type ShopGroupId = (typeof SHOP_GROUPS)[number]['id'];

/** An ingredient whose shop group is known. One without a row is listed under Other. */
export interface IngredientRecord {
  /** The name as compared (`ingredientKey`). */
  key: string;
  name: string;
  group: ShopGroupId;
}

/** What a person did to one week's shopping list. The list itself is worked out from the plan. */
export interface ShoppingListRecord {
  week_start: string;
  /** Keys of the lines ticked off. One no longer on the list is kept, so it is still ticked if the line returns. */
  ticked: string[];
  /** Lines the person added, as typed. */
  own: string[];
}
