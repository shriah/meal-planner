import { describe, expect, it } from 'vitest';
import { all, any, compileMatcher, is, matcherFields, MatcherSchema, not, oneOf, TRUE, type Matcher } from './matcher';
import { component, hasTag, tag, tagsOf } from './test-utils';
import type { Assignment } from './types';

const fishCurry = component('curry', { tags: tagsOf({ dietary: ['non-veg'], protein: ['fish'], regional: ['coastal-konkan'] }) });
const plainSubzi = component('subzi'); // no protein tag, no category
const at = (c: Assignment['c'], part: Assignment['part'] = c.part_id): Assignment =>
  ({ c, part, day: 'friday', meal: 'lunch' });
const test = (m: Matcher, a: Assignment) => compileMatcher(m)(a);

describe('matcher', () => {
  it('matches scalar and set fields with the right operators', () => {
    expect(test(hasTag('protein', 'fish'), at(fishCurry))).toBe(true);
    expect(test(hasTag('dietary', 'non-veg'), at(fishCurry))).toBe(true);
    expect(test(oneOf('tags', [tag('regional', 'north-indian'), tag('regional', 'coastal-konkan')]), at(fishCurry))).toBe(true);
    expect(test({ field: 'tags', op: 'hasAll', value: [tag('dietary', 'non-veg'), tag('dietary', 'veg')] }, at(fishCurry))).toBe(false);
    expect(test(is('id', fishCurry.id), at(fishCurry))).toBe(true);
    expect(test(oneOf('day', ['friday', 'saturday']), at(fishCurry))).toBe(true);
    expect(test(is('meal', 'dinner'), at(fishCurry))).toBe(false);
  });

  it('treats a missing scalar as never equal, so neq holds', () => {
    expect(test(is('category', 50), at(plainSubzi))).toBe(false);
    expect(test({ field: 'category', op: 'neq', value: 50 }, at(plainSubzi))).toBe(true);
    expect(test(oneOf('category', [50, 51]), at(plainSubzi))).toBe(false);
  });

  it('combines with all / any / not, where all([]) is true and any([]) is false', () => {
    expect(test(TRUE, at(plainSubzi))).toBe(true);
    expect(test(any(), at(plainSubzi))).toBe(false);
    expect(test(all(is('part', 2), not(hasTag('protein', 'dal'))), at(fishCurry))).toBe(true);
  });

  it('reads slot_part from the assignment and part from the component', () => {
    // Fish curry (part 2) placed in part 4.
    expect(test(is('slot_part', 4), at(fishCurry, 4))).toBe(true);
    expect(test(is('part', 2), at(fishCurry, 4))).toBe(true);
  });

  it('reads nothing for a field only stored rules hold, and never throws on a field it does not know', () => {
    // Dishes have no type, old category or old tag lists: such a leaf never equals or has a value.
    const stored: Matcher[] = [
      is('role', 'curry'), is('componentType', 'curry'), is('base_category_id', 1), is('extra_category_id', 1),
      is('curry_category', 'lentil'), is('dietary_tags', 'non-veg'), is('protein_tag', 'fish'), is('regional_tags', 'coastal-konkan'),
      is('occasion_tags', 'festive'),
    ];
    for (const m of stored) expect(test(m, at(fishCurry)), JSON.stringify(m)).toBe(false);
    expect(test({ field: 'colour', op: 'eq', value: 'red' } as unknown as Matcher, at(fishCurry))).toBe(false);
  });

  it('reads part, category and tags from the component', () => {
    const dish = component('curry', { part_id: 2, category_id: 50, tags: { 2: [5], 3: [1, 4] } });
    expect(test(is('part', 2), at(dish))).toBe(true);
    expect(test(is('part', 1), at(dish))).toBe(false);
    expect(test(is('category', 50), at(dish))).toBe(true);
    expect(test(is('category', 50), at(plainSubzi))).toBe(false);
    expect(test(is('tags', '2:5'), at(dish))).toBe(true);
    expect(test(is('tags', '3:4'), at(dish))).toBe(true);
    expect(test(is('tags', '2:6'), at(dish))).toBe(false);
    expect(test(is('tags', '2:5'), at(plainSubzi))).toBe(false);
    expect(test(oneOf('tags', ['9:9', '3:1']), at(dish))).toBe(true);
  });

  it('rejects a malformed tag value', () => {
    expect(MatcherSchema.safeParse({ field: 'tags', op: 'has', value: '2:5' }).success).toBe(true);
    expect(MatcherSchema.safeParse({ field: 'tags', op: 'has', value: 'x' }).success).toBe(false);
    expect(MatcherSchema.safeParse({ field: 'part', op: 'eq', value: 2 }).success).toBe(true);
  });

  it('lists referenced fields', () => {
    expect([...matcherFields(all(is('day', 'monday'), not(oneOf('id', [1, 2]))))].sort()).toEqual(['day', 'id']);
  });

  it('rejects unknown fields, operators invalid for the field kind, and wrong value types', () => {
    expect(MatcherSchema.safeParse(is('protein_tag', 'fish')).success).toBe(true);
    expect(MatcherSchema.safeParse({ field: 'colour', op: 'eq', value: 'red' }).success).toBe(false);
    expect(MatcherSchema.safeParse({ field: 'dietary_tags', op: 'eq', value: 'veg' }).success).toBe(false);
    expect(MatcherSchema.safeParse({ field: 'protein_tag', op: 'eq', value: 'tofu' }).success).toBe(false);
    expect(MatcherSchema.safeParse({ field: 'id', op: 'in', value: [1, 'x'] }).success).toBe(false);
    expect(MatcherSchema.safeParse({ all: [{ not: { field: 'day', op: 'eq', value: 'funday' } }] }).success).toBe(false);
  });
});
