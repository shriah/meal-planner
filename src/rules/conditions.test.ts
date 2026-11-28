import { describe, expect, it } from 'vitest';
import { all, any, is, not, oneOf, TRUE, type Matcher } from '@/planner';
import { CONDITION_FIELDS, fromMatcher, groupProblems, toMatcher, type ConditionGroup } from './conditions';

describe('conditions', () => {
  it('round-trips every shape the editor can show', () => {
    const shapes: Matcher[] = [
      TRUE,
      is('protein_tag', 'fish'),
      oneOf('protein_tag', ['fish', 'chicken']),
      not(is('dietary_tags', 'non-veg')),
      all(is('componentType', 'base'), is('base_category_id', 10)),
      all(is('part', 1), is('category', 10)),
      not(oneOf('part', [2, 3])),
      any(is('id', 3), not(oneOf('regional_tags', ['south-indian', 'coastal-konkan']))),
    ];
    for (const m of shapes) {
      const group = fromMatcher(m);
      expect(group, JSON.stringify(m)).not.toBeNull();
      expect(toMatcher(group!)).toEqual(m);
    }
  });

  it('reads neq leaves as "is not"', () => {
    expect(fromMatcher({ field: 'protein_tag', op: 'neq', value: 'fish' })).toEqual({
      join: 'all', conditions: [{ field: 'protein_tag', negate: true, values: ['fish'] }],
    });
  });

  it('refuses matchers that need nesting or fields the editor does not offer, instead of altering them', () => {
    expect(fromMatcher(all(is('id', 1), any(is('id', 2), is('id', 3))))).toBeNull();
    expect(fromMatcher(not(all(is('id', 1), is('id', 2))))).toBeNull();
    expect(fromMatcher(is('meal', 'lunch'))).toBeNull();
    expect(fromMatcher({ field: 'dietary_tags', op: 'hasAll', value: ['veg', 'jain'] })).toBeNull();
    expect(fromMatcher(any())).toBeNull();
  });

  it('builds single, multi-value and negated conditions', () => {
    const group: ConditionGroup = {
      join: 'any',
      conditions: [
        { field: 'part', negate: false, values: [2] },
        { field: 'dietary_tags', negate: true, values: ['veg', 'vegan'] },
      ],
    };
    expect(toMatcher(group)).toEqual(any(is('part', 2), not(oneOf('dietary_tags', ['veg', 'vegan']))));
  });

  it('offers parts, categories and tags, not component types, the old category fields or the old tag fields', () => {
    expect(CONDITION_FIELDS).toEqual(['part', 'id', 'category', 'tags', 'frequency']);
    expect(fromMatcher(all(is('part', 1), is('category', 10)))).toEqual({
      join: 'all', conditions: [{ field: 'part', negate: false, values: [1] }, { field: 'category', negate: false, values: [10] }],
    });
    // Old leaves still read, so rules written with them describe and edit as before.
    for (const old of [
      is('componentType', 'curry'), is('base_category_id', 10), is('extra_category_id', 3), is('curry_category', 'lentil'),
      is('protein_tag', 'fish'), is('dietary_tags', 'veg'), is('regional_tags', 'south-indian'), is('occasion_tags', 'festive'),
    ]) {
      expect(fromMatcher(all(is('id', 1), old)), JSON.stringify(old)).not.toBeNull();
    }
  });

  it('reads and builds tags conditions of one group', () => {
    for (const m of [is('tags', '5:2'), oneOf('tags', ['5:1', '5:2']), not(is('tags', '5:2')), all(is('part', 3), is('tags', '5:2'))]) {
      const group = fromMatcher(m);
      expect(group, JSON.stringify(m)).not.toBeNull();
      expect(toMatcher(group!)).toEqual(m);
    }
    expect(fromMatcher(is('tags', '5:2'))).toEqual({ join: 'all', conditions: [{ field: 'tags', negate: false, values: ['5:2'] }] });
    // "includes all of" one value reads as "is" that value.
    expect(fromMatcher({ field: 'tags', op: 'hasAll', value: ['5:2'] })).toEqual({ join: 'all', conditions: [{ field: 'tags', negate: false, values: ['5:2'] }] });
  });

  it('refuses a tags leaf over several groups, or "includes all of" several values', () => {
    expect(fromMatcher(oneOf('tags', ['5:1', '7:1']))).toBeNull();
    expect(fromMatcher({ field: 'tags', op: 'hasAll', value: ['5:1', '5:2'] })).toBeNull();
  });

  it('flags a tags condition whose values span groups', () => {
    expect(groupProblems({ join: 'all', conditions: [{ field: 'tags', negate: false, values: ['5:1', '7:1'] }] }))
      .toEqual(['condition 1: choose values of one tag group']);
  });

  it('flags conditions without values', () => {
    expect(groupProblems({ join: 'all', conditions: [{ field: 'id', negate: false, values: [] }] }))
      .toEqual(['condition 1: choose at least one value']);
  });
});
