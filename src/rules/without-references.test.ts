import { describe, expect, it } from 'vitest';
import { all, any, is, not, oneOf, type Matcher, type PlannerPart } from '@/planner';
import { capRules, defaultRules } from './defaults';
import { linkRule } from './owned';
import { describeSpec, RuleSpecSchema, type RuleSpecInput } from './templates';
import { withoutInMatcher, withoutOwnedLink, withoutReferences, type Cleanup, type Removed } from './without-references';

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
    ['an already-empty list is untouched, whatever the delete removes', oneOf('part', []), { parts: [7] }, oneOf('part', [])],
    ['an already-empty id list is untouched', oneOf('id', []), dish(1), oneOf('id', [])],
    ['an already-empty tags hasAny is untouched', { field: 'tags', op: 'hasAny', value: [] } as Matcher, { tagGroups: [2] }, { field: 'tags', op: 'hasAny', value: [] } as Matcher],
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

// ─── Rule specs ───────────────────────────────────────────────────────────────

const parse = (spec: RuleSpecInput) => RuleSpecSchema.parse(spec);
const clean = (spec: RuleSpecInput, removed: Removed): Cleanup => withoutReferences(parse(spec), removed);
const rewritten = (spec: RuleSpecInput): Cleanup => ({ kind: 'rewritten', spec });
const DELETE: Cleanup = { kind: 'delete' };
/** The cleaned spec parsed again, so defaults do not matter. */
const specOf = (c: Cleanup) => {
  if (c.kind !== 'rewritten' && c.kind !== 'ask') throw new Error(`expected a spec, got ${c.kind}`);
  return c.spec;
};
const params = (c: Cleanup) => (specOf(c) as { params: Record<string, unknown> }).params;

describe('withoutReferences: match-based templates', () => {
  const MATCH_TEMPLATES: [string, (m: Matcher) => RuleSpecInput][] = [
    ['exclude', (match) => ({ template: 'exclude', params: { match } })],
    ['limit', (match) => ({ template: 'limit', params: { match, per: 'week', max: 2 } })],
    ['no_repeat', (match) => ({ template: 'no_repeat', params: { match } })],
    ['allowed_meals', (match) => ({ template: 'allowed_meals', params: { match, meals: ['lunch'] } })],
    ['allowed_days', (match) => ({ template: 'allowed_days', params: { match, days: ['monday'] } })],
    ['prefer', (match) => ({ template: 'prefer', params: { match, direction: 'prefer', weight: 2 } })],
  ];
  describe.each(MATCH_TEMPLATES)('%s', (_name, make) => {
    it('is the same when it names nothing removed', () => {
      expect(clean(make(is('id', 1)), dish(2))).toEqual({ kind: 'same' });
    });
    it('loses a removed value from a list', () => {
      expect(params(clean(make(oneOf('id', [1, 2])), dish(2))).match).toEqual(oneOf('id', [1]));
    });
    it('is deleted when its match is left matching nothing', () => {
      expect(clean(make(is('id', 1)), dish(1))).toEqual(DELETE);
    });
    it('is deleted when its match is left matching everything', () => {
      expect(clean(make(not(is('id', 1))), dish(1))).toEqual(DELETE);
    });
    it('is deleted when a part in an all() is gone', () => {
      expect(clean(make(all(is('part', 4), is('category', 2))), { parts: [4] })).toEqual(DELETE);
    });
    it('drops a removed condition from an any()', () => {
      expect(params(clean(make(any(is('id', 1), is('category', 2))), dish(1))).match).toEqual(any(is('category', 2)));
    });
    it('is deleted when every condition of an any() is gone', () => {
      expect(clean(make(any(is('id', 1), is('id', 2))), dish(1, 2))).toEqual(DELETE);
    });
    it('keeps its strength, cost and scope when rewritten', () => {
      const spec = make(oneOf('id', [1, 2]));
      const withExtras = { ...spec, params: { ...spec.params, scope: { days: ['friday'] }, strength: 'prefer', cost: 4 } } as RuleSpecInput;
      if (spec.template === 'prefer' || spec.template === 'allowed_meals' || spec.template === 'allowed_days') return;
      expect(params(clean(withExtras, dish(2)))).toMatchObject({ scope: { days: ['friday'] }, strength: 'prefer', cost: 4 });
    });
  });

  it('a cleaned match in a prefer rule keeps its direction and weight', () => {
    const c = clean({ template: 'prefer', params: { match: oneOf('id', [1, 2]), direction: 'avoid', weight: 5 } }, dish(1));
    expect(params(c)).toMatchObject({ match: oneOf('id', [2]), direction: 'avoid', weight: 5 });
  });

  it('no_repeat loses a removed part from `parts`, and is deleted when none is left', () => {
    const spec: RuleSpecInput = { template: 'no_repeat', params: { match: is('frequency', 'normal'), parts: [4, 5] } };
    expect(params(clean(spec, { parts: [4] })).parts).toEqual([5]);
    expect(clean(spec, { parts: [4, 5] })).toEqual(DELETE);
  });

  it('a cap for a deleted part is deleted', () => {
    for (const rule of capRules(PARTS)) expect(clean(rule.spec, { parts: [PARTS[1].id, PARTS[2].id] })).toEqual(DELETE);
  });
});

const PARTS: PlannerPart[] = [
  { id: 10, name: 'Base', varied: true, legacy: 'base' },
  { id: 11, name: 'Curry', varied: true, legacy: 'curry' },
  { id: 12, name: 'Subzi', varied: true, legacy: 'subzi' },
  { id: 13, name: 'Extras', varied: false, legacy: 'extra' },
];

describe('withoutReferences: two-sided and list templates', () => {
  it('avoid_with is deleted when either side matches nothing or everything', () => {
    const spec = (match: Matcher, w: Matcher): RuleSpecInput => ({ template: 'avoid_with', params: { match, with: w } });
    expect(clean(spec(is('id', 1), is('id', 2)), dish(1))).toEqual(DELETE);
    expect(clean(spec(is('id', 1), is('id', 2)), dish(2))).toEqual(DELETE);
    expect(clean(spec(is('id', 1), not(is('id', 2))), dish(2))).toEqual(DELETE);
    expect(params(clean(spec(is('id', 1), oneOf('id', [2, 3])), dish(3))).with).toEqual(oneOf('id', [2]));
  });

  it('skip_when loses a removed part from `skip`, is deleted when none is left or `when` is vacuous', () => {
    const spec: RuleSpecInput = { template: 'skip_when', params: { when: is('id', 1), skip: [11, 12] } };
    expect(params(clean(spec, { parts: [11] })).skip).toEqual([12]);
    expect(clean(spec, { parts: [11, 12] })).toEqual(DELETE);
    expect(clean(spec, dish(1))).toEqual(DELETE);
  });

  it('require_with loses removed dishes and categories, is deleted when both are empty or `when` is vacuous', () => {
    const spec: RuleSpecInput = { template: 'require_with', params: { when: is('id', 1), components: [5, 6], categories: [2] } };
    expect(params(clean(spec, dish(5)))).toMatchObject({ components: [6], categories: [2] });
    expect(params(clean(spec, { categories: [2] }))).toMatchObject({ components: [5, 6], categories: [] });
    expect(clean(spec, { components: [5, 6], categories: [2] })).toEqual(DELETE);
    expect(clean(spec, dish(1))).toEqual(DELETE);
  });

  describe('comes_with', () => {
    const spec = (extra: object = {}): RuleSpecInput => ({
      template: 'comes_with',
      params: { match: is('id', 1), of: all(is('part', 11), oneOf('id', [5, 6])), ...extra },
    });
    it('loses a removed dish from `of`', () => {
      expect(params(clean(spec(), dish(6))).of).toEqual(all(is('part', 11), oneOf('id', [5])));
    });
    it('is deleted when `of` is left empty, when its part is gone, or when `match` matches nothing', () => {
      expect(clean(spec(), dish(5, 6))).toEqual(DELETE);
      expect(clean(spec(), { parts: [11] })).toEqual(DELETE);
      expect(clean(spec(), dish(1))).toEqual(DELETE);
    });
    it('loses a removed dish from `when`, and is deleted when a list empties or a part key is gone', () => {
      const waits = spec({ when: { 12: [7, 8] } });
      expect(params(clean(waits, dish(7))).when).toEqual({ 12: [8] });
      expect(clean(waits, dish(7, 8))).toEqual(DELETE);
      expect(clean(waits, { parts: [12] })).toEqual(DELETE);
    });
  });
});

describe('withoutReferences: rules that ask', () => {
  it('require asks when its match is left matching nothing, with the match emptied', () => {
    const c = clean({ template: 'require', params: { match: is('id', 1) } }, dish(1));
    expect(c.kind).toBe('ask');
    expect(params(c).match).toEqual({ any: [] });
    expect(RuleSpecSchema.safeParse(specOf(c)).success).toBe(true);
  });
  it('require is rewritten when something is left, and deleted when its match is left matching everything', () => {
    expect(clean({ template: 'require', params: { match: oneOf('id', [1, 2]) } }, dish(1)).kind).toBe('rewritten');
    expect(clean({ template: 'require', params: { match: not(is('id', 1)) } }, dish(1))).toEqual(DELETE);
  });
  it('only_allow is deleted when its parts empty, and is rewritten when some are left', () => {
    const spec: RuleSpecInput = { template: 'only_allow', params: { match: is('category', 2), parts: [11, 12] } };
    expect(params(clean(spec, { parts: [11] })).parts).toEqual([12]);
    expect(clean(spec, { parts: [11] }).kind).toBe('rewritten');
    expect(clean(spec, { parts: [11, 12] })).toEqual(DELETE);
  });
  it('only_allow asks when its match is left matching nothing (it would forbid the whole part), and is deleted when it matches everything', () => {
    const spec = (match: Matcher): RuleSpecInput => ({ template: 'only_allow', params: { match, parts: [11] } });
    const c = clean(spec(is('category', 2)), { categories: [2] });
    expect(c.kind).toBe('ask');
    expect(params(c)).toMatchObject({ match: { any: [] }, parts: [11] });
    expect(RuleSpecSchema.safeParse(specOf(c)).success).toBe(true);
    expect(clean(spec(not(is('category', 2))), { categories: [2] })).toEqual(DELETE);
  });
  it('pairs_with asks when its categories empty, and is rewritten when some are left', () => {
    const spec: RuleSpecInput = { template: 'pairs_with', params: { match: is('id', 1), categories: [2, 3] } };
    expect(params(clean(spec, { categories: [2] })).categories).toEqual([3]);
    expect(clean(spec, { categories: [2] }).kind).toBe('rewritten');
    const c = clean(spec, { categories: [2, 3] });
    expect(c.kind).toBe('ask');
    expect(params(c).categories).toEqual([]);
  });
  it('pairs_with is deleted when its match matches nothing', () => {
    expect(clean({ template: 'pairs_with', params: { match: is('id', 1), categories: [2] } }, dish(1))).toEqual(DELETE);
  });
});

describe('withoutReferences: tags and stock defaults', () => {
  it('a tag group removes every value of it from a rule', () => {
    const match = { field: 'tags', op: 'hasAny', value: ['2:1', '2:2', '3:1'] } as Matcher;
    const c = clean({ template: 'exclude', params: { match } }, { tagGroups: [2] });
    expect(params(c).match).toEqual({ field: 'tags', op: 'hasAny', value: ['3:1'] });
  });
  it('a tag value removes just that value', () => {
    const c = clean({ template: 'exclude', params: { match: tag('2', 1) } }, { tags: [{ group: 2, value: 1 }] });
    expect(c).toEqual(DELETE);
  });
  const stock = (key: string) => defaultRules(PARTS).find((r) => r.default_key === key)!.spec;
  it('variety and spacing lose a deleted part, and are deleted when no part is left', () => {
    for (const key of ['variety', 'spacing']) {
      expect(params(clean(stock(key), { parts: [11] })).match).toEqual(oneOf('part', [10, 12]));
    }
    expect(clean(stock('variety'), { parts: [10, 11, 12] })).toEqual(DELETE);
  });
  it('sides-only-when-asked loses a deleted part, and is deleted when none is left', () => {
    expect(params(clean(stock('sides-only-when-asked'), { parts: [11] })).match).toEqual(oneOf('part', [12, 13]));
    expect(clean(stock('sides-only-when-asked'), { parts: [11, 12, 13] })).toEqual(DELETE);
  });
  it('an extras limit for a deleted part is deleted', () => {
    expect(clean(stock('extras-limit-lunch'), { parts: [13] })).toEqual(DELETE);
  });
  it('frequency defaults are the same', () => {
    expect(clean(stock('prefer-frequent'), { parts: [11] })).toEqual({ kind: 'same' });
  });
});

describe('withoutOwnedLink: a dish\'s own links keep the behaviour deleteComponent and deleteCategory had', () => {
  const self = { id: 1, name: 'Idli' };
  const link = (l: Parameters<typeof linkRule>[1]) => parse(linkRule(self, l, PARTS).spec);
  const out = (spec: ReturnType<typeof parse>, removed: Removed) => withoutOwnedLink(spec, self.id, removed, PARTS);

  it('is not a link: undefined', () => {
    expect(out(parse({ template: 'exclude', params: { match: is('id', 1) } }), dish(2))).toBeUndefined();
  });
  it('a link to dishes loses a removed one, and is deleted when none is left', () => {
    const l = link({ mode: 'comes', target: { part: 11, kind: 'dish' }, values: [5, 6] });
    expect(out(l, dish(6))).toEqual(rewritten(linkRule(self, { mode: 'comes', target: { part: 11, kind: 'dish' }, values: [5] }, PARTS).spec));
    expect(out(l, dish(5, 6))).toEqual(DELETE);
  });
  it('"only with" a dish is not left forbidding every other dish: it is deleted, not left listing only the owner', () => {
    const l = link({ mode: 'with', target: { part: 11, kind: 'dish' }, values: [5] });
    expect(out(l, dish(5))).toEqual(DELETE);
  });
  it('a link to categories loses a removed one, and is deleted when none is left', () => {
    const l = link({ mode: 'never', target: { part: 11, kind: 'category' }, values: [2, 3] });
    expect(out(l, { categories: [3] })?.kind).toBe('rewritten');
    expect(out(l, { categories: [2, 3] })).toEqual(DELETE);
  });
  it('a pairing is deleted when its categories are all gone', () => {
    const l = link({ mode: 'with', target: { part: 10, kind: 'category' }, values: [2] });
    expect(l.template).toBe('pairs_with');
    expect(out(l, { categories: [2] })).toEqual(DELETE);
  });
  it('a link waiting for a dish loses it, and is deleted when that part is left empty', () => {
    const l = link({ mode: 'comes', target: { part: 11, kind: 'dish' }, values: [5], when: { 12: [7, 8] } });
    expect(out(l, dish(7))?.kind).toBe('rewritten');
    expect(out(l, dish(7, 8))).toEqual(DELETE);
  });
  it('a link to, or waiting for, a deleted part is deleted', () => {
    const l = link({ mode: 'comes', target: { part: 11, kind: 'dish' }, values: [5], when: { 12: [7] } });
    expect(out(l, { parts: [11] })).toEqual(DELETE);
    expect(out(l, { parts: [12] })).toEqual(DELETE);
  });
  it('a link that names nothing removed is the same', () => {
    const l = link({ mode: 'serve', target: { part: 11, kind: 'dish' }, values: [5] });
    expect(out(l, dish(99))).toEqual({ kind: 'same' });
  });
});

describe('a kept-off require rule', () => {
  it('is described without "Always include nothing"', () => {
    const c = clean({ template: 'require', params: { match: is('id', 1) } }, dish(1));
    expect(describeSpec(RuleSpecSchema.parse(specOf(c)))).toBe('Always include a dish (none chosen yet)');
  });
});

it('a rule that skips meals is left as it is by any delete', () => {
  const spec: RuleSpecInput = { template: 'skip_meal', params: { scope: { days: ['sunday'] } } };
  expect(clean(spec, { components: [1], categories: [2], parts: [1, 2] })).toEqual({ kind: 'same' });
});
