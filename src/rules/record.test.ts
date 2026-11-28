import { describe, expect, it } from 'vitest';
import { all, is, matcherFields, not, oneOf, type Constraint, type Matcher } from '@/planner';
import { cappedParts, compileRules, missingReferences, oldDishField, ruleLevel, type KnownIds, type RuleRecord } from './record';
import { RuleSpecSchema } from './templates';
import { capRules, defaultRules } from './defaults';
import { linkRule } from './owned';
import { TEST_RULE_PARTS } from './test-parts';

const known = { components: new Set([1, 2]), categories: new Set([10, 30]), parts: new Set([1, 2, 3, 4]), partOf: new Map<number, number>() };
const rule = (id: number, spec: unknown, enabled = true): RuleRecord =>
  ({ id, name: `Rule ${id}`, enabled, spec: spec as RuleRecord['spec'], created_at: '' });

describe('compileRules', () => {
  it('compiles enabled rules with stable ids, the rule name as label and the rule id for explanations', () => {
    const { constraints, issues } = compileRules([
      rule(7, { template: 'skip_when', params: { when: is('id', 1), skip: [2, 3] } }),
      rule(8, { template: 'exclude', params: { match: is('id', 2) } }, false),
    ], known, TEST_RULE_PARTS);
    expect(issues).toEqual([]);
    expect(constraints.map((c) => [c.id, c.label, c.ruleId, c.origin])).toEqual([
      ['rule:7:0', 'Rule 7', 7, 'rule'],
      ['rule:7:1', 'Rule 7', 7, 'rule'],
    ]);
  });

  it('skips and reports invalid rules instead of applying them', () => {
    const { constraints, issues } = compileRules([rule(1, { template: 'limit', params: { match: is('id', 1), per: 'week' } })], known, TEST_RULE_PARTS);
    expect(constraints).toEqual([]);
    expect(issues).toEqual([{ ruleId: 1, name: 'Rule 1', message: expect.stringContaining('invalid rule') }]);
  });

  it('skips and reports rules that refer to deleted components or categories', () => {
    const { constraints, issues } = compileRules([
      rule(1, { template: 'require_with', params: { when: is('category', 99), components: [3], categories: [30] } }),
    ], known, TEST_RULE_PARTS);
    expect(constraints).toEqual([]);
    expect(issues[0].message).toBe('refers to component #3, category #99, which no longer exists');
  });

  it('names a deleted part or category held in a part or category leaf', () => {
    const { constraints, issues } = compileRules([
      rule(1, { template: 'exclude', params: { match: all(is('part', 9), is('category', 99)) } }),
      rule(2, { template: 'only_allow', params: { match: is('category', 10), parts: [2, 8] } }),
      rule(3, { template: 'exclude', params: { match: is('category', 30) } }),
    ], known, TEST_RULE_PARTS);
    expect(constraints.map((c) => c.ruleId)).toEqual([3]);
    expect(issues.map((i) => i.message)).toEqual([
      'refers to part #9, category #99, which no longer exists',
      'refers to part #8, which no longer exists',
    ]);
    expect(missingReferences(RuleSpecSchema.parse({ template: 'skip_when', params: { when: is('id', 1), skip: [7] } }), known)).toEqual(['part #7']);
  });

  it('skips and names a rule that would leave out the first part', () => {
    const { constraints, issues } = compileRules([
      rule(1, { template: 'skip_when', params: { when: is('id', 1), skip: [1, 3] } }),
      rule(2, { template: 'skip_when', params: { when: is('id', 1), skip: [3] } }),
    ], known, TEST_RULE_PARTS);
    expect(issues).toEqual([{ ruleId: 1, name: 'Rule 1', message: expect.stringContaining('Base') }]);
    expect(constraints.map((c) => c.ruleId)).toEqual([2]);
  });

  it('no longer reads the old roles and skip names, and says so', () => {
    const { constraints, issues } = compileRules([
      rule(1, { template: 'only_allow', params: { match: is('id', 1), roles: ['curry'] } }),
      rule(2, { template: 'skip_when', params: { when: is('id', 1), skip: ['subzi'] } }),
      rule(3, { template: 'no_repeat', params: { match: is('id', 1), roles: ['curry'] } }),
    ], known, TEST_RULE_PARTS);
    expect(constraints).toEqual([]);
    expect(issues.map((i) => [i.ruleId, i.message.startsWith('invalid rule')])).toEqual([[1, true], [2, true], [3, true]]);
  });

  it('skips and reports a rule naming slot_part, which the planner cannot match, and still compiles the others', () => {
    const { constraints, issues } = compileRules([
      rule(1, { template: 'exclude', params: { match: is('slot_part', 2) } }),
      rule(2, { template: 'exclude', params: { match: is('id', 1) } }),
    ], known, TEST_RULE_PARTS);
    expect(issues).toEqual([{ ruleId: 1, name: 'Rule 1', message: expect.stringContaining('"slot_part"') }]);
    expect(constraints.map((c) => c.ruleId)).toEqual([2]);
  });

  describe('what gives way to a unit', () => {
    const skip = { template: 'skip_when', params: { when: is('id', 1), skip: [2, 3] } };
    const withKey = (r: RuleRecord, extra: Partial<RuleRecord>): RuleRecord => ({ ...r, ...extra });
    const compile = (r: RuleRecord) => compileRules([r], { ...known, components: new Set([1, 2, 3, 7]) }, TEST_RULE_PARTS).constraints;

    it('marks every constraint of an owned rule with its owner and the dish level', () => {
      const cs = compile(withKey(rule(1, skip), { owner_component_id: 7 }));
      expect(cs).toHaveLength(2);
      for (const c of cs) expect(c).toMatchObject({ owner: 7, level: 'dish' });
    });

    it('variety and spacing give way to asked-for sides', () => {
      for (const key of ['variety', 'spacing']) {
        const [c] = compile(withKey(rule(1, skip), { default_key: key }));
        expect(c).toMatchObject({ level: 'frequency' });
        expect(c).not.toHaveProperty('owner');
      }
    });

    it('extras caps give way to a unit only; prefer-frequent and avoid-rare to asked sides', () => {
      for (const key of ['extras-limit-breakfast', 'extras-limit-lunch', 'extras-limit-dinner']) {
        const limit = { template: 'limit', params: { match: is('componentType', 'extra'), per: 'meal', max: 2, strength: 'must' } };
        expect(compile(withKey(rule(1, limit), { default_key: key }))[0]).toMatchObject({ level: 'dish' });
      }
      for (const key of ['prefer-frequent', 'avoid-rare']) {
        const prefer = { template: 'prefer', params: { match: is('frequency', 'frequent'), direction: 'prefer', weight: 1 } };
        expect(compile(withKey(rule(1, prefer), { default_key: key }))[0]).toMatchObject({ level: 'frequency' });
      }
    });

    it('sides-only-when-asked yields to an ask', () => {
      expect(compile(withKey(rule(2, skip), { default_key: 'sides-only-when-asked' }))[0]).toMatchObject({ level: 'frequency' });
    });

    it('hand-written frequency rules give way to asked sides; other hand-written rules are unmarked', () => {
      const [weekly] = compile(rule(1, { template: 'limit', params: { match: is('id', 1), per: 'week', max: 3 } }));
      expect(weekly).toMatchObject({ level: 'frequency' });
      expect(weekly).not.toHaveProperty('owner');

      const [exclude] = compile(rule(1, { template: 'exclude', params: { match: is('id', 1) } }));
      expect(exclude).toMatchObject({ level: 'rule' });
      expect(exclude).not.toHaveProperty('owner');

      const [perMeal] = compile(rule(1, { template: 'limit', params: { match: is('id', 1), per: 'meal', max: 1 } }));
      expect(perMeal).toMatchObject({ level: 'rule' });

      const [prefer] = compile(rule(1, { template: 'prefer', params: { match: is('id', 1), direction: 'prefer' } }));
      expect(prefer).toMatchObject({ kind: 'prefer', level: 'frequency' });
    });

    it('splits a frequency rule with a minimum: the minimum still counts a brought dish, the maximum gives way', () => {
      const cs = compile(rule(4, { template: 'limit', params: { match: is('id', 1), per: 'week', min: 1, max: 3, strength: 'must' } }));
      expect(cs.map((c) => [c.id, c.kind === 'count' && c.bounds])).toEqual([
        ['rule:4:0', { hardMin: 1 }],
        ['rule:4:0:max', { hardMax: 3 }],
      ]);
      expect(cs[0]).toMatchObject({ level: 'rule' });
      expect(cs[1]).toMatchObject({ level: 'frequency' });
    });

    it("an owned rule's frequency constraints give way to asked sides and keep the owner", () => {
      const cs = compile(withKey(rule(1, { template: 'limit', params: { match: is('id', 7), per: 'week', max: 2 } }), { owner_component_id: 7 }));
      expect(cs).toEqual([expect.objectContaining({ owner: 7, level: 'frequency' })]);
    });

    it('compiles an owned serve rule to a pair with no level and no owner', () => {
      const [pair] = compile(withKey(rule(1, { template: 'require_with', params: { when: is('id', 1), components: [7] } }), { owner_component_id: 7 }));
      expect(pair.kind).toBe('pair');
      expect(pair).not.toHaveProperty('level');
      expect(pair).not.toHaveProperty('owner');
    });

    it('emits constraints in ascending rule id order even when rules arrive out of order', () => {
      const pairSpec = { template: 'require_with', params: { when: is('id', 1), components: [2] } };
      const { constraints } = compileRules([rule(9, pairSpec), rule(3, pairSpec), rule(5, pairSpec)], known, TEST_RULE_PARTS);
      expect(constraints.map((c) => c.ruleId)).toEqual([3, 5, 9]);
    });
  });
});

describe('the level each compiled rule sits on', () => {
  const lib = { ...known, components: new Set([1, 2, 3, 7]) };
  const compile = (r: RuleRecord) => compileRules([r], lib, TEST_RULE_PARTS).constraints;
  const levelsOf = (r: RuleRecord) => compile(r).map((c) => [c.id, 'level' in c ? c.level : undefined]);

  it('a hand-written per-meal limit is on the rule level', () => {
    expect(levelsOf(rule(1, { template: 'limit', params: { match: is('id', 1), per: 'meal', max: 2 } }))).toEqual([['rule:1:0', 'rule']]);
  });

  it('a per-week limit with both bounds splits: the minimum is a rule, the maximum is frequency', () => {
    const cs = compile(rule(1, { template: 'limit', params: { match: is('id', 1), per: 'week', min: 1, max: 3 } }));
    expect(cs.map((c) => [c.id, 'level' in c ? c.level : undefined])).toEqual([['rule:1:0', 'rule'], ['rule:1:0:max', 'frequency']]);
    expect(cs[0]).toMatchObject({ bounds: { hardMin: 1 } });
    expect(cs[1]).toMatchObject({ bounds: { hardMax: 3 } });
  });

  it('a per-week limit with only a minimum stays one rule-level body', () => {
    expect(levelsOf(rule(1, { template: 'limit', params: { match: is('id', 1), per: 'week', min: 1 } }))).toEqual([['rule:1:0', 'rule']]);
  });

  it('an owned rule is on the dish level and keeps its owner; an owned prefer is frequency', () => {
    const allowed = { ...rule(1, { template: 'allowed_days', params: { match: is('id', 1), days: ['monday'] } }), owner_component_id: 7 };
    expect(compile(allowed)).toMatchObject([{ level: 'dish', owner: 7 }]);
    const prefer = { ...rule(2, { template: 'prefer', params: { match: is('id', 1), direction: 'prefer' } }), owner_component_id: 7 };
    expect(compile(prefer)).toMatchObject([{ level: 'frequency', owner: 7 }]);
  });

  it('default rules sit where the design puts them', () => {
    const level = (key: string) => {
      const d = defaultRules(TEST_RULE_PARTS.list).find((r) => r.default_key === key)!;
      const [c] = compile({ ...d, id: 1, enabled: true, created_at: '' });
      return 'level' in c ? c.level : undefined;
    };
    expect(level('extras-limit-lunch')).toBe('dish');
    for (const key of ['variety', 'spacing', 'sides-only-when-asked', 'prefer-frequent', 'avoid-rare']) expect(level(key)).toBe('frequency');
    const want = { ...rule(1, { template: 'require', params: { match: is('componentType', 'curry') } }), default_key: 'want-curry' };
    expect(compile(want)).toMatchObject([{ level: 'dish' }]);
  });

  it('pairs carry no level', () => {
    const [c] = compile(rule(1, { template: 'comes_with', params: { match: is('id', 1), of: { all: [is('part', 2), is('id', 2)] } } }));
    expect(c.kind).toBe('pair');
    expect(c).not.toHaveProperty('level');
    const [d] = compile(rule(2, { template: 'require_with', params: { when: is('id', 1), components: [2] } }));
    expect(d).not.toHaveProperty('level');
  });
});

describe('ruleLevel', () => {
  it('names what a rule gives way to', () => {
    expect(ruleLevel(rule(1, { template: 'exclude', params: { match: is('id', 1), strength: 'must' } }))).toBe('rule');
    expect(ruleLevel(rule(2, { template: 'limit', params: { match: is('id', 1), per: 'week', min: 1, max: 3 } }))).toBe('frequency');
    expect(ruleLevel(rule(3, { template: 'require_with', params: { when: is('id', 1), components: [2] } }))).toBe('bring');
    const d = defaultRules(TEST_RULE_PARTS.list).find((r) => r.default_key === 'extras-limit-lunch')!;
    expect(ruleLevel({ ...d, id: 4, enabled: true, created_at: '' })).toBe('dish');
    expect(ruleLevel(rule(5, { template: 'nope' }))).toBeUndefined();
  });
});

describe('compiled rules are about parts', () => {
  const fieldsOf = (c: Constraint): Set<string> => {
    const out = new Set<string>();
    const add = (m: Matcher) => matcherFields(m).forEach((f) => out.add(f));
    if (c.kind === 'pair') [c.when, c.of, ...(c.inMeal ?? [])].forEach(add);
    else {
      add(c.select);
      if (c.kind === 'count' && c.when) add(c.when.exists);
    }
    return out;
  };
  const records = (...specs: RuleRecord[]) => specs.map((r, i) => ({ ...r, id: i + 1 }));
  const stored = (name: string, r: { name: string; spec: RuleRecord['spec']; default_key?: string; owner_component_id?: number }): RuleRecord =>
    ({ ...r, id: 0, enabled: true, created_at: '', name });
  const defaults = defaultRules(TEST_RULE_PARTS.list).map((r) => stored(r.name, r as never));
  const lib = { components: new Set([1, 2, 3]), categories: new Set<number>(), parts: new Set([1, 2, 3, 4]), partOf: new Map<number, number>() };
  const link = linkRule({ id: 1, name: 'Plain Rice' }, { mode: 'comes', target: { part: 4, kind: 'dish' }, values: [3], when: { 2: [2] } }, TEST_RULE_PARTS.list);

  it('leaves no role or componentType leaf in the defaults and a conditional link', () => {
    const { constraints, issues } = compileRules(records(stored('Plain Rice link', link), ...defaults), lib, TEST_RULE_PARTS);
    expect(issues).toEqual([]);
    expect(constraints.length).toBeGreaterThan(8);
    for (const c of constraints) {
      const fields = fieldsOf(c);
      expect(fields.has('role'), c.id).toBe(false);
      expect(fields.has('componentType'), c.id).toBe(false);
    }
    expect(constraints.some((c) => c.kind === 'pair' && fieldsOf(c).has('part'))).toBe(true);
  });

  const selectOf = (key: string, parts = TEST_RULE_PARTS) => {
    const rule = defaults.find((r) => r.default_key === key)!;
    const { constraints } = compileRules(records(rule), lib, parts);
    return constraints.map((c) => (c.kind === 'pair' ? undefined : c.select));
  };

  // A no-repeat select is the match, counted in every part.
  const repeated = (ids: number[]) => ({ all: [{ field: 'part', op: 'in', value: ids }] });

  it('variety and spacing name the varied parts, and sides-only names every part after the first', () => {
    expect(selectOf('variety')).toEqual([repeated([1, 2, 3])]);
    expect(selectOf('spacing')).toEqual([repeated([1, 2, 3])]);
    expect(selectOf('sides-only-when-asked')).toEqual([{ field: 'part', op: 'in', value: [2, 3, 4] }]);
  });

  it('a part that is not varied is left out of the variety and spacing defaults built over it', () => {
    const parts = { ...TEST_RULE_PARTS, list: TEST_RULE_PARTS.list.map((p) => (p.name === 'Subzi' ? { ...p, varied: false } : p)) };
    const over = defaultRules(parts.list).map((r) => stored(r.name, r as never));
    for (const key of ['variety', 'spacing']) {
      const { constraints } = compileRules(records(over.find((r) => r.default_key === key)!), lib, parts);
      expect(constraints.map((c) => (c.kind === 'pair' ? undefined : c.select))).toEqual([repeated([1, 2])]);
    }
  });

  it('plans an edited default as stored: only its component types become parts', () => {
    const rule = defaults.find((r) => r.default_key === 'variety')!;
    const edited = { ...rule, spec: { template: 'no_repeat', params: { match: is('componentType', 'curry'), within: 'week', strength: 'prefer', cost: 5, parts: [2] } } } as RuleRecord;
    const { constraints } = compileRules(records(edited), lib, TEST_RULE_PARTS);
    expect(constraints.map((c) => (c.kind === 'pair' ? undefined : c.select))).toEqual([
      { all: [{ field: 'part', op: 'eq', value: 2 }, { field: 'part', op: 'in', value: [2] }] },
    ]);
    const sides = defaults.find((r) => r.default_key === 'sides-only-when-asked')!;
    const narrowed = { ...sides, spec: { ...sides.spec, params: { ...sides.spec.params, match: is('componentType', 'extra') } } } as RuleRecord;
    expect(compileRules(records(narrowed), lib, TEST_RULE_PARTS).constraints.map((c) => (c.kind === 'pair' ? undefined : c.select)))
      .toEqual([{ field: 'part', op: 'eq', value: 4 }]);
  });

  it('keeps an edited part list: the planner varies only the parts the default lists', () => {
    const variety = defaults.find((r) => r.default_key === 'variety')!;
    const edited = { ...variety, spec: { ...variety.spec, params: { ...variety.spec.params, match: oneOf('part', [1, 2]) } } } as RuleRecord;
    const { constraints } = compileRules(records(edited), lib, TEST_RULE_PARTS);
    expect(constraints.map((c) => (c.kind === 'pair' ? undefined : c.select))).toEqual([repeated([1, 2])]);
  });

  it('plans a stored default as stored when the parts have changed since', () => {
    // Stage 4's part editing rewrites the unedited defaults when parts change; until then they keep what they name.
    const parts = { ...TEST_RULE_PARTS, list: [...TEST_RULE_PARTS.list, { id: 5, name: 'Dessert', varied: true }] };
    expect(selectOf('variety', parts)).toEqual([repeated([1, 2, 3])]);
    expect(selectOf('sides-only-when-asked', parts)).toEqual([{ field: 'part', op: 'in', value: [2, 3, 4] }]);
  });

  it('does not change the stored rule', () => {
    const rule = defaults.find((r) => r.default_key === 'variety')!;
    const before = JSON.stringify(rule);
    compileRules(records(rule), lib, TEST_RULE_PARTS);
    expect(JSON.stringify(rule)).toBe(before);
  });

  it('skips and names a rule over a component type when there are no legacy part ids to read it by', () => {
    const noLegacy = { list: TEST_RULE_PARTS.list };
    const old = rule(1, { template: 'limit', params: { match: is('componentType', 'base'), per: 'meal', max: 1, strength: 'must' } });
    const byPart = rule(2, { template: 'limit', params: { match: is('part', 1), per: 'meal', max: 1, strength: 'must' } });
    const { constraints, issues } = compileRules([old, byPart], known, noLegacy);
    expect(issues).toEqual([expect.objectContaining({ ruleId: 1, message: expect.stringContaining('"componentType"') })]);
    expect(constraints.map((c) => c.ruleId)).toEqual([2]);
    const category = rule(3, { template: 'limit', params: { match: is('base_category_id', 10), per: 'meal', max: 1, strength: 'must' } });
    expect(compileRules([category], known, noLegacy).issues).toHaveLength(1);
    expect(compileRules([old], known, TEST_RULE_PARTS).issues).toEqual([]);
  });
});

describe('a stored rule left on a field dishes no longer have', () => {
  // v24 and v27 leave a rule they cannot rewrite as it was; dishes have no old category or tag fields since v28.
  const leaves: [string, Matcher][] = [
    ['base_category_id', is('base_category_id', 10)], ['extra_category_id', is('extra_category_id', 30)],
    ['curry_category', is('curry_category', 'lentil')], ['dietary_tags', is('dietary_tags', 'veg')],
    ['protein_tag', { field: 'protein_tag', op: 'neq', value: 'fish' }], ['regional_tags', is('regional_tags', 'south-indian')],
    ['occasion_tags', not(is('occasion_tags', 'fasting'))],
  ];

  it.each(leaves)('is skipped and named, never planned to match nothing: %s', (field, match) => {
    const old = rule(1, { template: 'require', params: { match: all(is('part', 2), match), min: 1, strength: 'must' } });
    const byTag = rule(2, { template: 'require', params: { match: is('tags', '1:1'), min: 1, strength: 'must' } });
    const { constraints, issues } = compileRules([old, byTag], known, TEST_RULE_PARTS);
    expect(constraints.map((c) => c.ruleId)).toEqual([2]);
    expect(issues).toEqual([{ ruleId: 1, name: 'Rule 1', message: expect.stringContaining('which dishes no longer have') }]);
    expect(oldDishField(old.spec)).toBe(field);
  });

  it('is found in a link\'s condition too, and a rule on parts, categories and tags names none', () => {
    const link = { template: 'require_with', params: { when: is('protein_tag', 'fish'), components: [1], categories: [] } };
    expect(oldDishField(link)).toBe('protein_tag');
    expect(oldDishField({ template: 'exclude', params: { match: all(is('part', 2), is('category', 10), is('tags', '2:1')) } })).toBeUndefined();
  });
});

describe('links over parts', () => {
  const PARTS = TEST_RULE_PARTS.list;
  const known: KnownIds = {
    components: new Set([1, 2, 3, 12]), categories: new Set([10, 11, 30]), parts: new Set([1, 2, 3, 4]),
    partOf: new Map<number, number>(),
    // 10 and 11 are base categories, 30 an extra one.
    categoryPart: new Map([[10, 1], [11, 1], [30, 4]]),
  };
  const at = (id: number, spec: RuleRecord['spec']): RuleRecord => ({ ...rule(id, spec), owner_component_id: 12 });

  it('a pairing compiles against the first part: a dish of it outside the categories keeps the dish out', () => {
    const { constraints, issues } = compileRules([at(1, linkRule({ id: 12, name: 'Sambar' }, { mode: 'with', target: { part: 1, kind: 'category' }, values: [10] }, PARTS).spec)], known, TEST_RULE_PARTS);
    expect(issues).toEqual([]);
    expect(constraints).toMatchObject([{
      kind: 'count', select: all(is('id', 12), not(is('part', 1))), when: { exists: all(is('part', 1), not(oneOf('category', [10]))) }, bounds: { hardMax: 0 },
    }]);
  });

  it('skips a comes link that waits for the first part, which every meal holds', () => {
    const spec = { template: 'comes_with' as const, params: { match: is('id', 12), of: all(is('part', 4), oneOf('id', [3])), when: { 1: [1] } } };
    const { constraints, issues } = compileRules([at(1, spec)], known, TEST_RULE_PARTS);
    expect(constraints).toEqual([]);
    expect(issues).toEqual([{ ruleId: 1, name: 'Rule 1', message: 'waits for Base, which every meal holds' }]);
  });

  it('skips a link naming a category of another part than the one it points at', () => {
    const pairing = { template: 'pairs_with' as const, params: { match: is('id', 12), categories: [10, 30] } };
    const comes = linkRule({ id: 12, name: 'Sambar' }, { mode: 'comes', target: { part: 4, kind: 'category' }, values: [11] }, PARTS).spec;
    const { constraints, issues } = compileRules([at(1, pairing), at(2, comes)], known, TEST_RULE_PARTS);
    expect(constraints).toEqual([]);
    expect(issues.map((i) => i.message)).toEqual([
      'refers to category #30, which is not a category of Base',
      'refers to category #11, which is not a category of Extras',
    ]);
    // Without the categories' parts, nothing is checked.
    expect(compileRules([at(1, pairing)], { ...known, categoryPart: undefined }, TEST_RULE_PARTS).issues).toEqual([]);
  });
});

describe('links that point the wrong way', () => {
  const PARTS = TEST_RULE_PARTS.list;
  // Dish 12 is a subzi (part 3): the curry (2) is above it and the extras (4) below.
  const known: KnownIds = { components: new Set([1, 2, 3, 12]), categories: new Set<number>(), parts: new Set([1, 2, 3, 4]), partOf: new Map([[12, 3]]) };
  const link = (id: number, mode: 'comes' | 'serve', part: number, owner = 12): RuleRecord =>
    ({ ...rule(id, linkRule({ id: owner, name: 'Beans' }, { mode, target: { part, kind: 'dish' }, values: [3] }, PARTS).spec), owner_component_id: owner });
  const compile = (r: RuleRecord, k = known) => compileRules([r], k, TEST_RULE_PARTS);

  it('plans a comes link to a lower part and a serve link to a higher one', () => {
    expect(compile(link(1, 'comes', 4)).issues).toEqual([]);
    expect(compile(link(2, 'serve', 2)).issues).toEqual([]);
    expect(compile(link(2, 'serve', 2)).constraints).toHaveLength(1);
  });

  it('skips and names a comes link to a higher part', () => {
    const { constraints, issues } = compile(link(1, 'comes', 2));
    expect(constraints).toEqual([]);
    expect(issues).toEqual([{ ruleId: 1, name: 'Rule 1', message: 'points to Curry, which is no longer below Subzi' }]);
  });

  it('skips and names a serve link to a lower part, or to the owner\'s own part', () => {
    expect(compile(link(1, 'serve', 4)).issues.map((i) => i.message)).toEqual(['points to Extras, which is no longer above Subzi']);
    expect(compile(link(2, 'serve', 3)).issues.map((i) => i.message)).toEqual(['points to Subzi, which is no longer above Subzi']);
  });

  it('skips and names an upward comes link that waits for another part, the shape the upgrade leaves as comes', () => {
    // A "comes with" link to a higher part that waits for a dish of another part cannot become a serve link
    // without losing its condition, so the upgrade keeps it as comes; it is named here instead of planned.
    const waiting: RuleRecord = {
      ...rule(1, linkRule({ id: 12, name: 'Beans' }, { mode: 'comes', target: { part: 2, kind: 'dish' }, values: [3], when: { 4: [2] } }, PARTS).spec),
      owner_component_id: 12,
    };
    expect(waiting.spec.template).toBe('comes_with');
    expect('when' in waiting.spec.params && waiting.spec.params.when).toBeTruthy();
    const { constraints, issues } = compile(waiting);
    expect(constraints).toEqual([]);
    expect(issues.map((i) => i.message)).toEqual(['points to Curry, which is no longer below Subzi']);
  });

  it('plans a comes link to the owner\'s own part: it brings a sibling, which is not the wrong way', () => {
    const { constraints, issues } = compile(link(1, 'comes', 3));
    expect(issues).toEqual([]);
    expect(constraints).toHaveLength(1);
  });

  it('keeps a link whose owner has no known part, and a rule that is not the dish\'s own link', () => {
    expect(compile(link(1, 'comes', 2), { ...known, partOf: new Map() }).issues).toEqual([]);
    const notOwned = { ...link(1, 'comes', 2), owner_component_id: undefined };
    expect(compile(notOwned).issues).toEqual([]);
  });
});

describe('cappedParts', () => {
  const stored = (r: { name: string; spec: RuleRecord['spec'] }, id: number, enabled = true): RuleRecord => ({ ...r, id, enabled, created_at: '' });

  it('reads the parts capped at one per meal as the planner does: enabled, hard, unscoped', () => {
    const caps = capRules(TEST_RULE_PARTS.list).map((r, i) => stored(r, i + 1));
    expect([...cappedParts(caps, TEST_RULE_PARTS)].sort()).toEqual([2, 3]);
    expect([...cappedParts([{ ...caps[0], enabled: false }, caps[1]], TEST_RULE_PARTS)]).toEqual([3]);
    const soft = stored({ name: 'soft', spec: { template: 'limit', params: { match: is('part', 4), per: 'meal', max: 1, strength: 'prefer' } } }, 9);
    const two = stored({ name: 'two', spec: { template: 'limit', params: { match: is('part', 4), per: 'meal', max: 2 } } }, 10);
    const lunch = stored({ name: 'lunch', spec: { template: 'limit', params: { match: is('part', 4), per: 'meal', max: 1, scope: { meals: ['lunch'] } } } }, 11);
    expect([...cappedParts([soft, two, lunch], TEST_RULE_PARTS)]).toEqual([]);
    // An old rule over a component type is read through the converted parts.
    const old = stored({ name: 'old', spec: { template: 'limit', params: { match: is('componentType', 'extra'), per: 'meal', max: 1 } } }, 12);
    expect([...cappedParts([old], TEST_RULE_PARTS)]).toEqual([4]);
  });
});

describe('rules naming a tag', () => {
  const tagKnown: KnownIds = { ...known, tags: new Map([[5, new Set([1, 2])]]) };
  const exclude = (id: number, value: string | string[]) => rule(id, { template: 'exclude', params: { match: (Array.isArray(value) ? oneOf('tags', value) : is('tags', value)) as Matcher } });

  it('compiles a rule over a tag value that exists', () => {
    const { constraints, issues } = compileRules([exclude(1, '5:2')], tagKnown, TEST_RULE_PARTS);
    expect(issues).toEqual([]);
    expect(constraints).toHaveLength(1);
  });

  it('skips a rule whose tag value was deleted and names it', () => {
    const { constraints, issues } = compileRules([exclude(1, '5:3')], tagKnown, TEST_RULE_PARTS);
    expect(constraints).toEqual([]);
    expect(issues).toEqual([{ ruleId: 1, name: 'Rule 1', message: 'refers to tag #5:3, which no longer exists' }]);
  });

  it('names a deleted group, and each missing value of a list', () => {
    const spec = (r: RuleRecord) => RuleSpecSchema.parse(r.spec);
    expect(missingReferences(spec(exclude(1, '6:1')), tagKnown)).toEqual(['tag #6:1']);
    expect(missingReferences(spec(exclude(1, ['5:1', '5:7', '5:8'])), tagKnown)).toEqual(['tag #5:7', 'tag #5:8']);
  });

  it('checks nothing when the tag groups are not given', () => {
    expect(compileRules([exclude(1, '5:3')], known, TEST_RULE_PARTS).issues).toEqual([]);
  });
});
