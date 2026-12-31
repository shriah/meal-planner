/** The setup key of the rule saying which meals a first-part category is for. The seed writes the first of these. */
export const mealSetupKey = (categoryId: number): string => `meals:${categoryId}`;
