import { describe, expect, it } from 'vitest';
import type { OldCategory } from './old-category';
import type { ConvertedPartKey as ComponentType } from '@/types/part';
import type { OldDish } from './old-dish';
import { BUILT_IN_BASE_SEED_NAMES, BUILT_IN_EXTRA_SEED_NAMES, materializeSeedComponents } from './seed-data';
import {
  CONVERTED_PARTS,
  CONVERTED_TAG_GROUPS,
  convertDish,
  convertedValueIds,
  convertLibrary,
  areCurryTypes,
  legacyPartIds,
  storedDish,
  type ConvertIds,
  type ConvertLookup,
} from './parts';
import { typePartIds } from '@/rules/legacy-parts';

const PARTS: Record<ComponentType, number> = { base: 1, curry: 2, subzi: 3, extra: 4 };
const GROUPS = { dietary: 10, protein: 11, regional: 12, occasion: 13 } as const;
const ids: ConvertIds = { parts: PARTS, tagGroups: GROUPS };

const lookup = (over: Partial<ConvertLookup> = {}): ConvertLookup => ({
  parts: PARTS,
  curryCategory: new Map([['lentil', 50]]),
  knownCategories: new Set([1, 12, 50]),
  tagGroups: {
    dietary: { id: GROUPS.dietary, valueId: convertedValueIds('dietary') },
    protein: { id: GROUPS.protein, valueId: convertedValueIds('protein') },
    regional: { id: GROUPS.regional, valueId: convertedValueIds('regional') },
    occasion: { id: GROUPS.occasion, valueId: convertedValueIds('occasion') },
  },
  ...over,
});

const dish = (over: Partial<OldDish>): OldDish => ({
  id: 1,
  name: 'Dish',
  componentType: 'subzi',
  dietary_tags: ['veg'],
  regional_tags: [],
  occasion_tags: [],
  created_at: '2026-01-01T00:00:00.000Z',
  ...over,
});

const cat = (id: number, kind: OldCategory['kind'], name: string): OldCategory => ({
  id, kind, name, created_at: '2026-01-01T00:00:00.000Z',
});

describe('converted parts and tag groups', () => {
  it('lists parts in meal order, Extras not varied', () => {
    expect(Object.values(CONVERTED_PARTS).map((p) => [p.name, p.position, p.varied])).toEqual([
      ['Base', 0, true], ['Curry', 1, true], ['Subzi', 2, true], ['Extras', 3, false],
    ]);
  });

  it('lists tag groups in order with the right cardinality', () => {
    expect(Object.values(CONVERTED_TAG_GROUPS).map((g) => [g.name, g.multiple])).toEqual([
      ['Dietary', true], ['Protein', false], ['Region', true], ['Occasion', true],
    ]);
    expect(convertedValueIds('occasion')).toEqual(new Map([['fasting', 1], ['festive', 2]]));
  });
});

describe('convertDish', () => {
  it('converts a curry with its curry type category and tags', () => {
    const sambar = dish({
      componentType: 'curry', curry_category: 'lentil', dietary_tags: ['veg'],
      protein_tag: 'dal', regional_tags: ['south-indian'],
    });
    const out = convertDish(sambar, lookup());
    expect(out.part_id).toBe(PARTS.curry);
    expect(out.category_id).toBe(50);
    expect(out.tags).toEqual({
      [GROUPS.dietary]: [1], [GROUPS.protein]: [6], [GROUPS.regional]: [1], [GROUPS.occasion]: [],
    });
    expect(out.curry_category).toBe('lentil');
  });

  it('takes a base category from base_category_id', () => {
    const out = convertDish(dish({ componentType: 'base', base_category_id: 1 }), lookup());
    expect([out.part_id, out.category_id]).toEqual([PARTS.base, 1]);
  });

  it('takes an extra category from extra_category_id', () => {
    const out = convertDish(dish({ componentType: 'extra', extra_category_id: 12 }), lookup());
    expect([out.part_id, out.category_id]).toEqual([PARTS.extra, 12]);
  });

  it('leaves a subzi without a category', () => {
    const out = convertDish(dish({}), lookup());
    expect(out.part_id).toBe(PARTS.subzi);
    expect('category_id' in out).toBe(false);
  });

  it('leaves category_id unset for a curry with no curry_category, without crashing', () => {
    const out = convertDish(dish({ componentType: 'curry' }), lookup());
    expect(out.part_id).toBe(PARTS.curry);
    expect('category_id' in out).toBe(false);
  });

  it('leaves category_id unset when the old category was deleted, keeping the dish', () => {
    const out = convertDish(dish({ componentType: 'base', base_category_id: 99 }), lookup());
    expect(out.name).toBe('Dish');
    expect(out.part_id).toBe(PARTS.base);
    expect('category_id' in out).toBe(false);
  });

  it('drops a stale category_id when the old fields no longer give one', () => {
    const out = convertDish(dish({ componentType: 'curry', category_id: 50 }), lookup());
    expect('category_id' in out).toBe(false);
  });

  it('gives an empty protein list when no protein is set, and does not mutate its input', () => {
    const input = dish({});
    const before = JSON.stringify(input);
    expect(convertDish(input, lookup()).tags?.[GROUPS.protein]).toEqual([]);
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe('convertLibrary', () => {
  const categories = [cat(1, 'base', 'rice-based'), cat(12, 'extra', 'crunchy')];

  it('gives categories their part and creates curry categories only for curry types in use', () => {
    const out = convertLibrary({
      categories,
      components: [
        dish({ id: 1, componentType: 'curry', curry_category: 'paneer' }),
        dish({ id: 2, componentType: 'curry', curry_category: 'lentil' }),
        dish({ id: 3, componentType: 'curry', curry_category: 'lentil' }),
        dish({ id: 4, componentType: 'curry' }),
      ],
    }, ids);
    expect(out.categories.map((c) => [c.name, c.part_id])).toEqual([['rice-based', PARTS.base], ['crunchy', PARTS.extra]]);
    expect(out.newCategories.map((c) => [c.kind, c.name, c.part_id])).toEqual([
      ['curry', 'lentil', PARTS.curry], ['curry', 'paneer', PARTS.curry],
    ]);
    expect(out.components.map((c) => c.part_id)).toEqual([PARTS.curry, PARTS.curry, PARTS.curry, PARTS.curry]);
    expect(out.components.every((c) => !('category_id' in c))).toBe(true);
  });

  it('converts base and extra dishes against the given categories', () => {
    const out = convertLibrary({
      categories,
      components: [
        dish({ id: 1, componentType: 'base', base_category_id: 1 }),
        dish({ id: 2, componentType: 'extra', extra_category_id: 12 }),
        dish({ id: 3, componentType: 'base', base_category_id: 77 }),
      ],
    }, ids);
    expect(out.components.map((c) => c.category_id)).toEqual([1, 12, undefined]);
  });

  it('ignores curry_category on a dish that is not a curry', () => {
    const out = convertLibrary({ categories, components: [dish({ id: 1, componentType: 'subzi', curry_category: 'paneer' })] }, ids);
    expect(out.newCategories).toEqual([]);
  });

  it('creates no curry categories for a library without curries', () => {
    const out = convertLibrary({ categories, components: [dish({ componentType: 'base' })] }, ids);
    expect(out.newCategories).toEqual([]);
  });
});

describe('legacyPartIds', () => {
  const parts = [
    { id: 7, name: 'Base', legacy: 'base' }, { id: 8, name: 'Curry', legacy: 'curry' },
    { id: 9, name: 'Subzi', legacy: 'subzi' }, { id: 10, name: 'Extras', legacy: 'extra' },
  ] as const;

  it('maps each component type to the part marked with it', () => {
    expect(legacyPartIds(parts)).toEqual({ base: 7, curry: 8, subzi: 9, extra: 10 });
  });

  it('still finds a renamed part, and never finds one by its name alone', () => {
    expect(legacyPartIds(parts.map((p) => (p.id === 7 ? { ...p, name: 'Mains' } : p)))).toEqual({ base: 7, curry: 8, subzi: 9, extra: 10 });
    expect(() => legacyPartIds(parts.map(({ id, name }) => ({ id, name })) as never)).toThrow(/Base/);
  });

  it('throws when a converted part is missing', () => {
    expect(() => legacyPartIds(parts.filter((p) => p.name !== 'Curry'))).toThrow(/Curry/);
  });
});

describe('legacy-type checks', () => {
  const part = (legacy?: ComponentType) => ({ legacy });

  it('typePartIds gives the ids only while one part per component type is left', () => {
    const typed = (legacy?: ComponentType, id = 0) => ({ id, ...part(legacy) });
    expect(typePartIds([typed('base', 1), typed('curry', 2), typed('subzi', 3), typed('extra', 4)])).toEqual({ base: 1, curry: 2, subzi: 3, extra: 4 });
    expect(typePartIds([typed('base', 1), typed('curry', 2), typed('subzi', 3)])).toBeUndefined();
    expect(typePartIds([typed('base', 1), typed('curry', 2), typed('subzi', 3), typed(undefined, 4)])).toBeUndefined();
    expect(typePartIds([])).toBeUndefined();
  });

  it('areCurryTypes is true only for the starting Curry part (by its marker) with some categories', () => {
    const lentil = { id: 1, name: 'Lentil', part_id: 2, created_at: '' };
    expect(areCurryTypes({ legacy: 'curry' }, [lentil])).toBe(true);
    expect(areCurryTypes({ legacy: 'curry' }, [])).toBe(false);
    expect(areCurryTypes({ legacy: 'extra' }, [lentil])).toBe(false);
    expect(areCurryTypes({}, [lentil])).toBe(false);
    expect(areCurryTypes(undefined, [lentil])).toBe(false);
  });
});

describe('storedDish', () => {
  it('keeps only the part, category and tags of a converted dish, with its name, frequency, notes and time', () => {
    const converted = convertDish(dish({ id: 4, componentType: 'curry', curry_category: 'lentil', protein_tag: 'dal', frequency: 'rare', notes: 'tangy' }), lookup());
    expect(storedDish(converted)).toEqual({
      id: 4, name: 'Dish', part_id: PARTS.curry, category_id: 50, tags: converted.tags, frequency: 'rare', notes: 'tangy', created_at: '2026-01-01T00:00:00.000Z',
    });
  });

  it('leaves out a category, frequency, notes or id the dish does not have', () => {
    const { id: _id, ...unsaved } = convertDish(dish({ componentType: 'subzi' }), lookup());
    void _id;
    expect(storedDish(unsaved)).toEqual({ name: 'Dish', part_id: PARTS.subzi, tags: unsaved.tags, created_at: '2026-01-01T00:00:00.000Z' });
  });

  it('gives every seeded dish no old field', () => {
    const seeded = materializeSeedComponents({
      base: Object.fromEntries(BUILT_IN_BASE_SEED_NAMES.map((n, i) => [n, i + 1])),
      extra: Object.fromEntries(BUILT_IN_EXTRA_SEED_NAMES.map((n, i) => [n, 11 + i])),
    } as never);
    for (const d of seeded) {
      const stored = storedDish(convertDish({ ...d, id: 1 }, lookup()));
      expect(Object.keys(stored).sort(), d.name).toEqual(Object.keys(stored).filter((k) => ['id', 'name', 'part_id', 'category_id', 'tags', 'frequency', 'notes', 'created_at'].includes(k)).sort());
    }
  });
});
