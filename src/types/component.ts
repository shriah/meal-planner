// The old dish vocabularies: values of the type, curry-type and tag fields dishes held before v28. Dishes no longer
// have those fields (they hold a part, a category and tags); the lists stay because rules stored before then may still
// name them (see `FIELDS` in the planner's matcher), and the one-time conversion reads them.
export const DIETARY_TAGS = ['veg', 'non-veg', 'vegan', 'jain', 'eggetarian'] as const;
export type DietaryTag = (typeof DIETARY_TAGS)[number];
export const PROTEIN_TAGS = ['fish', 'chicken', 'mutton', 'egg', 'paneer', 'dal', 'none'] as const;
export type ProteinTag = (typeof PROTEIN_TAGS)[number];
export const CURRY_CATEGORIES = [
  'lentil', 'legume', 'paneer', 'chicken', 'mutton', 'fish', 'egg', 'vegetable', 'stew', 'soup', 'dairy',
] as const;
export type CurryCategory = (typeof CURRY_CATEGORIES)[number];
export const REGIONAL_TAGS = ['south-indian', 'north-indian', 'coastal-konkan', 'pan-indian'] as const;
export type RegionalTag = (typeof REGIONAL_TAGS)[number];
// Which days a dish suits is not a tag: a dish limited to certain days owns an `allowed_days` rule.
export const OCCASION_TAGS = ['fasting', 'festive'] as const;
export type OccasionTag = (typeof OCCASION_TAGS)[number];

// Frequency preference: how often the planner should favour a component
export const FREQUENCIES = ['frequent', 'normal', 'rare'] as const;
export type Frequency = (typeof FREQUENCIES)[number];

/** A dish as stored: the part it fills, its category within that part, and its tags. */
export interface ComponentRecord {
  id: number;
  name: string;
  part_id: number;
  /** Category within the part. Absent (or null) when the dish has none. */
  category_id?: number | null;
  /** Tag group id -> value ids. */
  tags: Record<number, number[]>;
  frequency?: Frequency; // defaults to 'normal' in generator
  notes?: string;
  /** Main ingredients to buy, by name, without amounts. Absent when nobody has said. */
  ingredients?: string[];
  created_at: string;
}
