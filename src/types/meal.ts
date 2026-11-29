/** A saved meal: the dishes it holds, by part id (a part with no dish has no key). */
export interface MealRecord {
  id: number;
  name?: string;
  parts: Record<number, number[]>;
  created_at: string;
}
