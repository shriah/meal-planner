import { describe, expect, it } from 'vitest';
import { all, any, is, not, oneOf, type Matcher } from '@/planner';
import { withoutInMatcher, type Removed } from './without-references';

const dish = (...ids: number[]): Removed => ({ components: ids });
const tag = (g: string, v: number) => ({ field: 'tags', op: 'has', value: `${g}:${v}` }) as Matcher;

describe('withoutInMatcher: leaves', () => {
  const rows: [string, Matcher, Removed, Matcher | 'nothing' | 'everything'][] = [
    ['eq on a removed dish matches nothing', is('id', 5), dish(5), 'nothing'],
    ['eq on another dish is unchanged', is('id', 5), dish(6), is('id', 5)],
    ['in loses the removed dish', oneOf('id', [1, 2, 3]), dish(2), oneOf('id', [1, 3])],
    ['in with no value left matches nothing', oneOf('id', [1, 2]), dish(1, 2), 'nothing'],
    ['neq on a removed dish matches everything', { field: 'id', op: 'neq', value: 4 }, dish(4), 'everything'],
    ['category eq on a removed category', is('category', 3), { categories: [3] }, 'nothing'],
    ['base_category_id and extra_category_id are categories too', oneOf('base_category_id', [3, 4]), { categories: [3] }, oneOf('base_category_id', [4])],
    ['part eq on a removed part', is('part', 7), { parts: [7] }, 'nothing'],
    ['part in loses a removed part', oneOf('part', [7, 8]), { parts: [7] }, oneOf('part', [8])],
    ['has on a removed tag value', tag('2', 1), { tags: [{ group: 2, value: 1 }] }, 'nothing'],
    ['has on a removed tag group', tag('2', 1), { tagGroups: [2] }, 'nothing'],
    ['has on another value of the group is unchanged', tag('2', 3), { tags: [{ group: 2, value: 1 }] }, tag('2', 3)],
    ['hasAny loses a removed tag value', { field: 'tags', op: 'hasAny', value: ['2:1', '2:2', '3:1'] } as Matcher, { tags: [{ group: 2, value: 1 }] }, { field: 'tags', op: 'hasAny', value: ['2:2', '3:1'] } as Matcher],
    ['hasAny loses every value of a removed group', { field: 'tags', op: 'hasAny', value: ['2:1', '2:2', '3:1'] } as Matcher, { tagGroups: [2] }, { field: 'tags', op: 'hasAny', value: ['3:1'] } as Matcher],
    ['hasAny with no value left matches nothing', { field: 'tags', op: 'hasAny', value: ['2:1'] } as Matcher, { tagGroups: [2] }, 'nothing'],
    ['hasAll containing a removed value matches nothing', { field: 'tags', op: 'hasAll', value: ['2:1', '3:1'] } as Matcher, { tags: [{ group: 2, value: 1 }] }, 'nothing'],
    ['a field that names no id is untouched', is('day', 'monday'), dish(1), is('day', 'monday')],
    ['frequency is untouched', is('frequency', 'rare'), { components: [1], parts: [1] }, is('frequency', 'rare')],
  ];
  it.each(rows)('%s', (_name, matcher, removed, expected) => {
    expect(withoutInMatcher(matcher, removed)).toEqual(expected);
  });
});

describe('withoutInMatcher: groups', () => {
  const gone = is('id', 9);
  const kept = is('part', 1);
  const rows: [string, Matcher, Matcher | 'nothing' | 'everything'][] = [
    ['all with a nothing child is nothing', all(kept, gone), 'nothing'],
    ['all drops an everything child', all(kept, { field: 'id', op: 'neq', value: 9 }), all(kept)],
    ['all with only everything children is everything', all({ field: 'id', op: 'neq', value: 9 }), 'everything'],
    ['any drops a nothing child', any(kept, gone), any(kept)],
    ['any with no child left is nothing', any(gone, is('id', 9)), 'nothing'],
    ['any with an everything child is everything', any(kept, { field: 'id', op: 'neq', value: 9 }), 'everything'],
    ['not of nothing is everything', not(gone), 'everything'],
    ['not of everything is nothing', not({ field: 'id', op: 'neq', value: 9 }), 'nothing'],
    ['not keeps what is left', not(oneOf('id', [1, 9])), not(oneOf('id', [1]))],
    ['nested: all(part, not(removed)) keeps the part', all(kept, not(gone)), all(kept)],
  ];
  it.each(rows)('%s', (_name, matcher, expected) => {
    expect(withoutInMatcher(matcher, dish(9))).toEqual(expected);
  });

  it('a matcher with no removed reference comes back deep-equal, even an empty group', () => {
    for (const m of [all(is('part', 1), not(oneOf('id', [1, 2]))), any(), all(), is('day', 'friday')]) {
      expect(withoutInMatcher(m, dish(99))).toEqual(m);
    }
  });
});
