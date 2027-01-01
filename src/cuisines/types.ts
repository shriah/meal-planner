// What a cuisine is: data only. Adding one means adding a file with a `Cuisine` and listing it in `index.ts`; no code
// asks which cuisine it is. `build-library.ts` turns the chosen ones into rows.
import type { Day, Meal } from '@/planner';
import type { DietaryTag, OccasionTag } from '@/types/component';
import type { ConvertedTagGroupKey } from '@/types/tags';
import type { ShopGroupId } from '@/types/ingredient';
import type { StartingPartKey } from '@/types/part';

export interface CuisinePart {
  key: StartingPartKey;
  name: string;
  /** Its name beside another cuisine, when `name` is only this one's. */
  nameInMix?: string;
  varied: boolean;
  /** Its place in a meal among all starting parts, lowest first. */
  order: number;
  /** The meals guided setup starts by asking for it at. */
  usual: readonly Meal[];
}

export interface CuisineCategory {
  part: StartingPartKey;
  /** Cuisines naming the same category of a part share it. */
  name: string;
  /** What guided setup calls it, when that is not its name. */
  label?: string;
  /** For a category of the first part: the meals guided setup starts by choosing it for. */
  usual?: readonly Meal[];
}

export interface CuisineDish {
  name: string;
  part: StartingPartKey;
  category?: string;
  diet: readonly DietaryTag[];
  /** A value of the Protein group, by name. */
  protein?: string;
  /** Regions of the cuisine. */
  regions?: readonly string[];
  occasions?: readonly OccasionTag[];
  /** What to buy, without salt. Each is in the cuisine's `ingredients`. */
  ingredients: readonly string[];
  /** The days it may be planned on; any when absent. */
  days?: readonly Day[];
  /** The meals it may be planned at, when its category's are too many. */
  meals?: readonly Meal[];
  /** The first part's categories it goes with; none at all means it is never planned by itself. */
  goesWith?: readonly string[];
  /** Dishes of a lower part, one of which it usually comes with. */
  comesWith?: { part: StartingPartKey; dishes: readonly string[] };
}

/** Which meals the dishes of a first-part category are for, in a library nobody has answered setup's questions for. */
export interface CategoryMeals {
  category: string;
  /** The rule's name. */
  name: string;
  meals: readonly Meal[];
}

export interface Cuisine {
  id: string;
  label: string;
  /** Two of its dishes, to show what it is like. */
  examples: readonly string[];
  /** Shown under the label instead of its examples. */
  hint?: string;
  /** Its value in the region group. None: its dishes belong to no region. */
  region?: string;
  /** Regions within it. Its dishes then carry `region` too only beside another cuisine. */
  regions?: readonly string[];
  /** Its parts; the one ordered first holds the main dish of a meal. */
  parts: readonly CuisinePart[];
  categories: readonly CuisineCategory[];
  /** Absent: each category at its usual meals. */
  categoryMeals?: readonly CategoryMeals[];
  /** The tag values a library starts with, whether or not a dish carries them, and what the starting ones are called here. */
  tags: Partial<Record<Exclude<ConvertedTagGroupKey, 'regional'>, { values: readonly string[]; words?: Readonly<Record<string, string>> }>>;
  /** Ingredients other cuisines name differently, by their name: a mix then buys one thing, not two. */
  calls?: Readonly<Record<string, string>>;
  ingredients: Partial<Record<Exclude<ShopGroupId, 'other'>, readonly string[]>>;
  dishes: readonly CuisineDish[];
  /** The library somebody gets who skips setup without choosing any. */
  whenSkipped?: true;
  /** Chosen instead of the others, not with them. */
  alone?: true;
}
