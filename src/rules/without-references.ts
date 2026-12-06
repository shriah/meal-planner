// Rewriting a rule so it no longer names what was deleted. A removed reference matches nothing; the rest is simplified
// from there. Pure: the service `cleanRules` applies it to the stored rules.
import { isLeaf, type Matcher } from '@/planner';
import { cleanWhen, linkRule, readLink, type LinkParts } from './owned';
import { parseTagValue, refKindOf, type RuleSpec, type RuleSpecInput } from './templates';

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

/** Whether `removed` takes away anything of this kind. */
function hasRemoved(kind: ReturnType<typeof refKindOf>, removed: Removed): boolean {
  switch (kind) {
    case 'components': return !!removed.components?.length;
    case 'categories': return !!removed.categories?.length;
    case 'parts': return !!removed.parts?.length;
    case 'tags': return !!removed.tags?.length || !!removed.tagGroups?.length;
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
    // A list this delete emptied before we got here (stock defaults follow a deleted part first) matches nothing too.
    if (gone.length === 0 && values.length === 0 && many && m.op !== 'hasAll' && hasRemoved(refKindOf(m.field), removed)) return 'nothing';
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

// ─── Rule specs ───────────────────────────────────────────────────────────────

/**
 * What a delete does to one rule. `ask` is a rule whose match left nothing to match but that is not safe to just drop
 * (a rule that can never be met, or that lists nothing to pair with): the person decides between deleting it and
 * keeping it switched off, and `spec` is what is kept (the references removed).
 */
export type Cleanup =
  | { kind: 'same' }
  | { kind: 'rewritten'; spec: RuleSpecInput }
  | { kind: 'delete' }
  | { kind: 'ask'; spec: RuleSpecInput };

const SAME: Cleanup = { kind: 'same' };
const DELETE: Cleanup = { kind: 'delete' };

/** What a match that can never hold is stored as when its rule is kept. */
const NOTHING: Matcher = { any: [] };

const without = <T>(list: readonly T[], gone: readonly T[] | undefined): T[] => (gone?.length ? list.filter((v) => !gone.includes(v)) : [...list]);

/** The cleaned dish lists a link waits for, by part id; undefined means the rule must go (a part gone or a list emptied). */
function cleanWait(when: Record<string, number[]>, removed: Removed): Record<string, number[]> | undefined {
  const out: Record<string, number[]> = {};
  for (const [part, ids] of Object.entries(when)) {
    if (removed.parts?.includes(Number(part))) return undefined;
    const left = without(ids, removed.components);
    if (left.length === 0) return undefined;
    out[part] = left;
  }
  return out;
}

/** `m` cleaned: the matcher, or `vacuous` when what is left matches nothing or everything. */
const settle = (m: Matcher, removed: Removed): { matcher: Matcher } | { vacuous: 'nothing' | 'everything' } => {
  const s = withoutInMatcher(m, removed);
  return typeof s === 'string' ? { vacuous: s } : { matcher: s };
};

type Params = Record<string, unknown>;

/**
 * `spec` without the references in `removed`. Treats a removed reference as matching nothing and simplifies; a rule left
 * matching nothing or everything does nothing useful, so it is deleted. A rule that would then forbid more or can never
 * be met (`require`, `only_allow` with no part, `pairs_with` with no category) asks instead.
 */
export function withoutReferences(spec: RuleSpec, removed: Removed): Cleanup {
  const p = spec.params as Params;
  // `next` is the rewritten params, or a verdict.
  const result = (next: Params | Cleanup): Cleanup => {
    if ('kind' in next) return next as Cleanup;
    if (JSON.stringify(next) === JSON.stringify(p)) return SAME;
    return { kind: 'rewritten', spec: { template: spec.template, params: next } as RuleSpecInput };
  };
  const m = (key: string): Matcher | undefined => {
    const s = settle(p[key] as Matcher, removed);
    return 'matcher' in s ? s.matcher : undefined;
  };
  const matchOnly = (key = 'match'): Cleanup => {
    const cleaned = m(key);
    return cleaned ? result({ ...p, [key]: cleaned }) : DELETE;
  };

  switch (spec.template) {
    case 'exclude': case 'limit': case 'allowed_meals': case 'allowed_days': case 'prefer':
      return matchOnly();
    case 'no_repeat': {
      const match = m('match');
      if (!match) return DELETE;
      const parts = spec.params.parts;
      const left = parts && without(parts, removed.parts);
      // Left out, `parts` would mean every part: wider than the rule was.
      if (parts && left!.length === 0) return DELETE;
      return result({ ...p, match, ...(left && { parts: left }) });
    }
    case 'avoid_with': {
      const match = m('match');
      const w = m('with');
      return match && w ? result({ ...p, match, with: w }) : DELETE;
    }
    case 'skip_when': {
      const when = m('when');
      const skip = without(spec.params.skip, removed.parts);
      return when && skip.length > 0 ? result({ ...p, when, skip }) : DELETE;
    }
    case 'require_with': {
      const when = m('when');
      const components = without(spec.params.components, removed.components);
      const categories = without(spec.params.categories, removed.categories);
      return when && components.length + categories.length > 0 ? result({ ...p, when, components, categories }) : DELETE;
    }
    case 'comes_with': {
      const match = m('match');
      const of = m('of');
      if (!match || !of) return DELETE;
      const wait = spec.params.when;
      const when = wait && cleanWait(wait, removed);
      if (wait && !when) return DELETE;
      return result({ ...p, match, of, ...(when && { when }) });
    }
    case 'require': {
      const s = settle(spec.params.match, removed);
      if ('vacuous' in s) return s.vacuous === 'everything' ? DELETE : { kind: 'ask', spec: { template: 'require', params: { ...p, match: NOTHING } } as RuleSpecInput };
      return result({ ...p, match: s.matcher });
    }
    case 'only_allow': {
      const match = m('match');
      if (!match) return DELETE;
      const parts = without(spec.params.parts, removed.parts);
      const next = { ...p, match, parts };
      if (parts.length === 0) return { kind: 'ask', spec: { template: 'only_allow', params: next } as RuleSpecInput };
      return result(next);
    }
    case 'pairs_with': {
      const match = m('match');
      if (!match) return DELETE;
      const categories = without(spec.params.categories, removed.categories);
      const next = { ...p, match, categories };
      if (categories.length === 0) return { kind: 'ask', spec: { template: 'pairs_with', params: next } as RuleSpecInput };
      return result(next);
    }
  }
}

/**
 * A dish's own link (`owner` owns the rule) without what was deleted, or undefined when the rule is not a link. A link
 * is cleaned by what it says, not by how it is stored: a link left naming no dish or category is deleted, since the dish
 * is then unlimited (the stored "only with" shape would otherwise be left forbidding every other dish).
 * `parts` are the parts the link was made over, in meal order.
 */
export function withoutOwnedLink(spec: RuleSpec, owner: number, removed: Removed, parts: LinkParts): Cleanup | undefined {
  const link = readLink({ spec: spec as RuleSpecInput }, parts);
  if (!link) return undefined;
  if (removed.parts?.includes(link.target.part)) return DELETE;
  const gone = link.target.kind === 'dish' ? removed.components : removed.categories;
  const values = without(link.values, gone);
  const wait = link.when && cleanWait(link.when, removed);
  if (link.when && !wait) return DELETE;
  if (values.length === 0) return DELETE;
  if (values.length === link.values.length && JSON.stringify(wait) === JSON.stringify(link.when)) return SAME;
  const kept = cleanWhen(wait);
  return { kind: 'rewritten', spec: linkRule({ id: owner, name: '' }, { ...link, values, ...(kept && { when: kept }) }, parts).spec };
}
