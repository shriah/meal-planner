// Rewriting a rule so it no longer names what was deleted. A removed reference matches nothing; the rest is simplified
// from there. Pure: the service `cleanRules` applies it to the stored rules.
import { isLeaf, type Matcher } from '@/planner';
import { parseTagValue, refKindOf } from './templates';

/** What a delete takes away, by id. A tag value is a group and a value id. */
export interface Removed {
  components?: number[];
  parts?: number[];
  categories?: number[];
  tagGroups?: number[];
  tags?: { group: number; value: number }[];
}

/** The result of simplifying a matcher: itself, or a collapse to one of the two extremes. */
export type Simplified = Matcher | 'nothing' | 'everything';

/** Whether one value of a leaf's field is a removed reference. */
function isRemoved(field: Parameters<typeof refKindOf>[0], value: unknown, removed: Removed): boolean {
  switch (refKindOf(field)) {
    case 'components': return !!removed.components?.includes(value as number);
    case 'categories': return !!removed.categories?.includes(value as number);
    case 'parts': return !!removed.parts?.includes(value as number);
    case 'tags': {
      const tag = parseTagValue(value);
      return !!tag && (!!removed.tagGroups?.includes(tag.group) || !!removed.tags?.some((t) => t.group === tag.group && t.value === tag.value));
    }
    default: return false;
  }
}

/**
 * `m` without the references in `removed`. A leaf on a removed value loses it (`'nothing'` when no value is left; `hasAll`
 * is `'nothing'` as soon as one is gone; `neq` on a removed value is `'everything'`). `all` is `'nothing'` if a child is,
 * and drops children that are `'everything'`; `any` is `'everything'` if a child is, and drops those that are
 * `'nothing'`; `not` swaps the two. A matcher that names no removed reference comes back unchanged.
 */
export function withoutInMatcher(m: Matcher, removed: Removed): Simplified {
  if (isLeaf(m)) {
    if (!refKindOf(m.field)) return m;
    const many = Array.isArray(m.value);
    const values = (many ? m.value : [m.value]) as unknown[];
    const gone = values.filter((v) => isRemoved(m.field, v, removed));
    if (gone.length === 0) return m;
    if (m.op === 'neq') return 'everything';
    if (m.op === 'hasAll') return 'nothing';
    const left = values.filter((v) => !gone.includes(v));
    return left.length === 0 ? 'nothing' : ({ ...m, value: left } as Matcher);
  }
  if ('not' in m) {
    const inner = withoutInMatcher(m.not, removed);
    if (inner === m.not) return m;
    return inner === 'nothing' ? 'everything' : inner === 'everything' ? 'nothing' : { not: inner };
  }
  const isAll = 'all' in m;
  const children = isAll ? m.all : m.any;
  const results = children.map((c) => withoutInMatcher(c, removed));
  if (results.every((r, i) => r === children[i])) return m;
  // `all` is decided by a child that matches nothing, `any` by one that matches everything.
  const decisive = isAll ? 'nothing' : 'everything';
  const neutral = isAll ? 'everything' : 'nothing';
  if (results.includes(decisive)) return decisive;
  const left = results.filter((r): r is Matcher => r !== neutral);
  if (left.length === 0) return neutral;
  return isAll ? { all: left } : { any: left };
}
