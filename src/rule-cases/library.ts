// The shared test library: fixed dishes and categories, so a case's result changes only when the rules
// or the planner do. It holds no days, meals or never-auto rules; a case adds those. Case-only dishes use
// ids from 900 up.
import type { CategoryRecord } from '@/types/category';
import { CONVERTED_PARTS, CONVERTED_TAG_GROUP_KEYS, convertedValueIds, type ConvertLookup } from '@/db/parts';
import type { PlannerPart } from '@/planner';
import type { TagGroupRecord } from '@/types/tags';
import { CURRY_CATEGORIES, type ComponentRecord, type CurryCategory } from '@/types/component';
import { linkRule, type LinkKind, type LinkMode, type LinkScope, type LinkStrength } from '@/rules';
import type { CaseLibrary, CaseRule } from './types';

const CREATED = '2026-01-01T00:00:00.000Z';

const cat = (id: number, kind: CategoryRecord['kind'], name: string): CategoryRecord => ({ id, kind, name, created_at: CREATED });

// The converted parts, ids 1 to 4 in meal order, and the lookup the Stage 1 converter would build for this library.
const PART_KEYS = ['base', 'curry', 'subzi', 'extra'] as const;
const PART_ID = { base: 1, curry: 2, subzi: 3, extra: 4 };
/** The id of each converted part in CASE_PARTS. */
export const CASE_PART_ID: Readonly<typeof PART_ID> = PART_ID;
export const CASE_PARTS: PlannerPart[] = PART_KEYS.map((k) => ({
  id: PART_ID[k], name: CONVERTED_PARTS[k].name, varied: CONVERTED_PARTS[k].varied, legacy: k,
}));
type PartKey = (typeof PART_KEYS)[number];

/** A link as a converted case writes it: `to` names the part it points at (its dishes, unless `kind` says categories), and `when` waits by part. */
export interface CaseLinkInput {
  mode: LinkMode;
  to: PartKey;
  kind?: LinkKind;
  values: number[];
  strength?: LinkStrength;
  scope?: LinkScope;
  when?: Partial<Record<PartKey, number[]>>;
}

/** A dish's link over the converted parts, built by the app's `linkRule`. */
export function caseLink(owner: { id: number; name: string }, link: CaseLinkInput): CaseRule {
  const { to, kind = 'dish', when, ...rest } = link;
  const waits = when && Object.fromEntries(Object.entries(when).map(([k, ids]) => [PART_ID[k as PartKey], ids!]));
  return linkRule(owner, { ...rest, target: { part: PART_ID[to], kind }, ...(waits && { when: waits }) }, CASE_PARTS);
}

/** Curry categories as the converter creates them: one per curry type, ids from 21, named by the type. */
const CURRY_CATEGORY_IDS = new Map(CURRY_CATEGORIES.map((name, i) => [name, 21 + i]));

/** The converter's lookup over `categories`: tag group ids 1 to 4 in group order. */
export function caseLookup(categories: readonly CategoryRecord[]): ConvertLookup {
  return {
    parts: PART_ID,
    curryCategory: CURRY_CATEGORY_IDS,
    knownCategories: new Set(categories.map((c) => c.id)),
    tagGroups: Object.fromEntries(
      CONVERTED_TAG_GROUP_KEYS.map((k, i) => [k, { id: i + 1, valueId: convertedValueIds(k) }]),
    ) as ConvertLookup['tagGroups'],
  };
}

const CATEGORIES: CategoryRecord[] = [
  { ...cat(1, 'base', 'Rice-based'), part_id: 1 }, { ...cat(2, 'base', 'Tiffin'), part_id: 1 }, { ...cat(3, 'base', 'Breads'), part_id: 1 },
  { ...cat(11, 'extra', 'Condiments'), part_id: 4 }, { ...cat(12, 'extra', 'Crunchy'), part_id: 4 }, { ...cat(13, 'extra', 'Dairy'), part_id: 4 },
  ...CURRY_CATEGORIES.map((name) => ({ ...cat(CURRY_CATEGORY_IDS.get(name)!, 'curry', name), part_id: 2 })),
];

/** Every test dish is veg: tag group 1 (Dietary) value 1, nothing in the Protein, Region or Occasion groups. */
const VEG_TAGS = (): Record<number, number[]> => ({ 1: [1], 2: [], 3: [], 4: [] });
const dish = (id: number, name: string, part: PartKey, category_id?: number): ComponentRecord => ({
  id, name, part_id: PART_ID[part], ...(category_id !== undefined && { category_id }), tags: VEG_TAGS(), frequency: 'normal', created_at: CREATED,
});
/** A dish of the Base part in base category `category`. */
export const caseBase = (id: number, name: string, category: number): ComponentRecord => dish(id, name, 'base', category);
/** A dish of the Curry part in the category of its curry type. */
export const caseCurry = (id: number, name: string, type: CurryCategory): ComponentRecord => dish(id, name, 'curry', CURRY_CATEGORY_IDS.get(type));
/** A dish of the Subzi part, with no category. */
export const caseSubzi = (id: number, name: string): ComponentRecord => dish(id, name, 'subzi');
/** A dish of the Extras part in extra category `category`. */
export const caseExtra = (id: number, name: string, category: number): ComponentRecord => dish(id, name, 'extra', category);
const base = caseBase;
const curry = caseCurry;
const subzi = caseSubzi;
const extra = caseExtra;

const DISHES: ComponentRecord[] = [
  base(1, 'Pongal', 1), base(2, 'Rice', 1),
  base(3, 'Idli', 2), base(4, 'Dosa', 2), base(5, 'Upma', 2),
  base(6, 'Roti', 3), base(7, 'Chapati', 3),
  curry(8, 'Sambar', 'lentil'), curry(9, 'Rasam', 'soup'), curry(10, 'Dal', 'lentil'), curry(11, 'Chole', 'legume'),
  subzi(12, 'Beans Poriyal'), subzi(13, 'Aloo Gobi'),
  extra(14, 'Coconut Chutney', 11), extra(15, 'Pickle', 11),
  extra(16, 'Papad', 12), extra(17, 'Curd', 13),
  // The spec names 17 dishes and the brief asks for 18: this is the one added to make up the count.
  extra(18, 'Tomato Chutney', 11),
];

/**
 * A library of these dishes and categories, with lookups by name. Each dish names its part: one of the four converted
 * parts (ids 1 to 4) by default, or one of `parts`.
 */
export function libraryOf(
  dishes: ComponentRecord[],
  { parts, categories = [], tagGroups }: { parts?: PlannerPart[]; categories?: CategoryRecord[]; tagGroups?: TagGroupRecord[] } = {},
): CaseLibrary {
  const list = parts ?? CASE_PARTS;
  const converted = dishes.map((d) => {
    if (d.part_id === undefined || !list.some((p) => p.id === d.part_id)) throw new Error(`dish "${d.name}" has no part among ${list.map((p) => p.id).join(', ')}`);
    return d as ComponentRecord;
  });
  return {
    parts: parts ?? CASE_PARTS,
    dishes: converted,
    categories,
    ...(tagGroups && { tagGroups }),
    partId(name) {
      const p = (parts ?? CASE_PARTS).find((x) => x.name === name);
      if (!p) throw new Error(`no part "${name}"`);
      return p.id;
    },
    dish(name) {
      const d = converted.find((x) => x.name === name);
      if (!d) throw new Error(`no test dish "${name}"`);
      return d;
    },
    category(name) {
      const c = categories.find((x) => x.name === name);
      if (!c) throw new Error(`no test category "${name}"`);
      return c;
    },
  };
}

export const TEST_LIBRARY: CaseLibrary = libraryOf(DISHES, { categories: CATEGORIES });
