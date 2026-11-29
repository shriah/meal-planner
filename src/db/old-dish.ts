// A dish as stored before v28: a component type, base and extra categories (by id and by built-in name), a curry type
// and four tag lists, with the part, category and tags v21 derived from them beside. Only the one-time conversion
// (`convertDish`), the seed data (written in these terms and converted on seeding) and the Dexie upgrades read it.
import type { BUILT_IN_BASE_CATEGORY_NAMES, BUILT_IN_EXTRA_CATEGORY_NAMES } from '@/types/category';
import type { CurryCategory, DietaryTag, Frequency, OccasionTag, ProteinTag, RegionalTag } from '@/types/component';
import type { ConvertedPartKey } from '@/types/part';

export type BaseType = (typeof BUILT_IN_BASE_CATEGORY_NAMES)[number];
export type ExtraCategory = (typeof BUILT_IN_EXTRA_CATEGORY_NAMES)[number];

export interface OldDish {
  id: number;
  name: string;
  componentType?: ConvertedPartKey;
  base_category_id?: number | null;
  base_type?: BaseType;
  extra_category_id?: number | null;
  extra_category?: ExtraCategory;
  curry_category?: CurryCategory;
  dietary_tags?: DietaryTag[];
  protein_tag?: ProteinTag;
  regional_tags?: RegionalTag[];
  occasion_tags?: OccasionTag[];
  frequency?: Frequency;
  notes?: string;
  created_at: string;
  part_id?: number;
  category_id?: number | null;
  tags?: Record<number, number[]>;
}

/** The fields v28 strips from every dish row. */
export const OLD_DISH_KEYS = [
  'componentType', 'base_category_id', 'base_type', 'extra_category_id', 'extra_category', 'curry_category',
  'dietary_tags', 'protein_tag', 'regional_tags', 'occasion_tags',
] as const satisfies readonly (keyof OldDish)[];
