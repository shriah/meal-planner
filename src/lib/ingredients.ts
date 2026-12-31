/** An ingredient name as compared: "Curry Leaves" and "curryleaves" are one ingredient. */
export const ingredientKey = (name: string): string => name.replace(/\s+/g, '').toLowerCase();

const tidy = (name: string) => name.trim().replace(/\s+/g, ' ');

/** `list` with the names in `text` (split at commas and line breaks) added: each once, in the spelling `known` uses. */
export function addIngredients(list: readonly string[], text: string, known: readonly string[]): string[] {
  const spelling = new Map(known.map((name) => [ingredientKey(name), name]));
  const have = new Set(list.map(ingredientKey));
  const out = [...list];
  for (const typed of text.split(/[,\n]/).map(tidy)) {
    const key = ingredientKey(typed);
    if (!key || have.has(key)) continue;
    have.add(key);
    out.push(spelling.get(key) ?? typed);
  }
  return out;
}

/** Known names that contain what is typed and are not on the list yet, those that start with it first. */
export function suggestIngredients(text: string, list: readonly string[], known: readonly string[], max = 6): string[] {
  const typed = ingredientKey(text);
  if (!typed) return [];
  const have = new Set(list.map(ingredientKey));
  const starts = (name: string) => (ingredientKey(name).startsWith(typed) ? 0 : 1);
  return known
    .filter((name) => ingredientKey(name).includes(typed) && !have.has(ingredientKey(name)))
    .sort((a, b) => starts(a) - starts(b) || a.localeCompare(b))
    .slice(0, max);
}

/** Every name once by key, keeping the first spelling, in alphabetical order. */
export function uniqueIngredients(names: readonly string[]): string[] {
  const byKey = new Map<string, string>();
  for (const name of names) if (!byKey.has(ingredientKey(name))) byKey.set(ingredientKey(name), name);
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}
