import { describe, expect, it } from 'vitest';
import { is } from '@/planner';
import { capRules, HAND_TEMPLATE_IDS, type RuleRecord } from '@/rules';
import type { CategoryRecord } from '@/types/category';
import type { ComponentRecord } from '@/types/component';
import { MAX_LIST_ITEMS } from './limits';
import { buildSlice, type AssistantData } from './retrieve';
import { TEST_TAG_GROUPS, withParts } from '@/services/test-input';

const dish = (id: number, name: string, extra: Partial<ComponentRecord> = {}): ComponentRecord =>
  ({ id, name, componentType: 'curry', dietary_tags: [], regional_tags: [], occasion_tags: [], created_at: '', ...extra });
const rule = (id: number, spec: unknown, extra: Partial<RuleRecord> = {}): RuleRecord =>
  ({ id, name: `Rule ${id}`, enabled: true, spec: spec as RuleRecord['spec'], created_at: '', ...extra });
const exclude = (componentId: number) => ({ template: 'exclude', params: { match: is('id', componentId) } });
const data = (over: Partial<AssistantData> = {}): AssistantData => ({ tagGroups: TEST_TAG_GROUPS, ...withParts({ library: [], categories: [], rules: [], ...over }) });

describe('buildSlice', () => {
  it('returns a named dish with the rules that reference it and the rules it owns', () => {
    const slice = buildSlice('why no Pulao on Monday', data({
      library: [dish(1, 'Pulao'), dish(2, 'Dal')],
      rules: [rule(10, exclude(1)), rule(11, exclude(2)), rule(12, exclude(2), { owner_component_id: 1 })],
    }));
    expect(slice.dishes).toEqual([{ id: 1, name: 'Pulao', part: 'Curry' }]);
    expect(slice.rules.map((r) => r.id).sort()).toEqual([10, 12]);
    expect(slice.rules.find((r) => r.id === 12)?.ownerComponentId).toBe(1);
    expect(slice.rules.find((r) => r.id === 10)?.description).toContain('Pulao');
    expect(slice.mentionsAnything).toBe(true);
  });

  it('matches case-insensitively, and by tag or category name', () => {
    const library = [dish(1, 'Palak', { tags: { 2: [5] } }), dish(2, 'Dal'), dish(3, 'Poori', { componentType: 'base', base_category_id: 5 })];
    const categories: CategoryRecord[] = [{ id: 5, kind: 'base', name: 'Bread-based', created_at: '' }];
    expect(buildSlice('ANY PANEER dishes?', data({ library })).dishes.map((d) => d.id)).toEqual([1]);
    expect(buildSlice('too much bread-based', data({ library, categories })).dishes.map((d) => d.id)).toEqual([3]);
  });

  it('finds a dish by a value of a tag group the user made, with none of the old tag arrays', () => {
    const tagGroups = [...TEST_TAG_GROUPS, { id: 9, name: 'Spice level', position: 4, multiple: false, values: [{ id: 1, name: 'Fiery' }, { id: 2, name: 'Mild' }], created_at: '' }];
    const bare = (id: number, name: string, tags: Record<number, number[]>) => ({ id, name, part_id: 1, tags, created_at: '' }) as unknown as ComponentRecord;
    const library = [bare(1, 'Misal', { 9: [1] }), bare(2, 'Khichdi', { 9: [2] }), bare(3, 'Poha', {})];
    const slice = buildSlice('anything fiery for lunch', { ...data({ library }), tagGroups });
    expect(slice.dishes.map((d) => d.id)).toEqual([1]);
  });

  it('reads tags, not the old fields: a dish is not found by a value only its old field holds', () => {
    const library = [dish(1, 'Palak', { protein_tag: 'paneer' }), dish(2, 'Sambar', { curry_category: 'lentil' })];
    expect(buildSlice('any paneer or lentil dishes?', data({ library })).dishes).toEqual([]);
  });

  it('does not match a value named none', () => {
    const library = [dish(1, 'Palak', { tags: { 2: [7] } })];
    expect(buildSlice('none of these', data({ library })).dishes).toEqual([]);
  });

  it('does not offer curry types as categories', () => {
    const categories: CategoryRecord[] = [
      { id: 5, kind: 'base', name: 'bread-based', created_at: '' },
      { id: 6, kind: 'extra', name: 'liquid', created_at: '' },
      { id: 7, kind: 'curry', name: 'lentil', created_at: '' },
    ];
    const library = [dish(1, 'Sambar', { curry_category: 'lentil' })];
    expect(buildSlice('anything', data({ library, categories })).summary.categories).toEqual(['bread-based', 'liquid']);
    // Nor is a dish matched through a curry category's name.
    const named = [dish(2, 'Rasam', { base_category_id: 7 })];
    expect(buildSlice('too much lentil', data({ library: named, categories })).dishes).toEqual([]);
  });

  it('matches one word of a Devanagari dish name', () => {
    const slice = buildSlice('आज पनीर क्यों नहीं', data({ library: [dish(1, 'पनीर मखनी'), dish(2, 'दाल')] }));
    expect(slice.dishes.map((d) => d.id)).toEqual([1]);
  });

  it('matches one word of an accented dish name without splitting at the accent', () => {
    const library = [dish(1, 'Crème brûlée'), dish(2, 'Brule')];
    expect(buildSlice('any crème tonight', data({ library })).dishes.map((d) => d.id)).toEqual([1]);
    expect(buildSlice('any brûlée tonight', data({ library })).dishes.map((d) => d.id)).toEqual([1]);
  });

  it('still matches a whole name with brackets', () => {
    expect(buildSlice('is dal (tadka) planned', data({ library: [dish(1, 'Dal (Tadka)')] })).dishes.map((d) => d.id)).toEqual([1]);
  });

  it('returns both a short dish name and a longer one containing it', () => {
    const slice = buildSlice('can I have rice twice', data({ library: [dish(1, 'Rice'), dish(2, 'Rice kheer'), dish(3, 'Dal')] }));
    expect(slice.dishes.map((d) => d.id).sort()).toEqual([1, 2]);
  });

  it('caps dishes and rules, keeping rules owned by a matched dish first', () => {
    const library = [dish(1, 'Pulao'), ...Array.from({ length: 30 }, (_, i) => dish(100 + i, `Pulao ${i}`))];
    const rules = [
      ...Array.from({ length: 30 }, (_, i) => rule(200 + i, exclude(1))),
      rule(999, exclude(500), { owner_component_id: 1 }),
    ];
    const slice = buildSlice('pulao', data({ library, rules }));
    expect(slice.dishes).toHaveLength(MAX_LIST_ITEMS);
    expect(slice.dishes[0].id).toBe(1);
    expect(slice.rules).toHaveLength(MAX_LIST_ITEMS);
    expect(slice.rules[0].id).toBe(999);
  });

  it('is empty for empty data', () => {
    const slice = buildSlice('hello', data({ tagGroups: [] }));
    expect(slice.summary.templates).not.toContain('comes_with');
    expect(slice).toEqual({
      dishes: [], rules: [],
      summary: {
        categories: [], dishCount: 0, ruleCount: 0, templates: HAND_TEMPLATE_IDS,
        parts: [
          { id: 1, name: 'Base', capped: false, categories: [] }, { id: 2, name: 'Curry', capped: false, categories: [] },
          { id: 3, name: 'Subzi', capped: false, categories: [] }, { id: 4, name: 'Extras', capped: false, categories: [] },
        ],
        tagGroups: [],
      },
      mentionsAnything: false,
    });
  });

  it('lists the tag groups in order with their value names, for drafting a dish\'s tags', () => {
    const tagGroups = [
      { id: 8, name: 'Spice level', position: 1, multiple: false, values: [{ id: 1, name: 'Mild' }, { id: 2, name: 'Hot' }], created_at: '' },
      { id: 9, name: 'Diet', position: 0, multiple: true, values: [{ id: 1, name: 'Veg' }], created_at: '' },
    ];
    expect(buildSlice('hello', data({ tagGroups })).summary.tagGroups).toEqual([
      { id: 9, name: 'Diet', multiple: true, values: [{ id: 1, name: 'Veg' }] },
      { id: 8, name: 'Spice level', multiple: false, values: [{ id: 1, name: 'Mild' }, { id: 2, name: 'Hot' }] },
    ]);
  });

  it('summarises categories and counts without listing every dish', () => {
    const slice = buildSlice('hello', data({
      library: [dish(1, 'Dal'), dish(2, 'Rice')],
      categories: [{ id: 5, kind: 'base', name: 'rice-based', created_at: '' }],
      rules: [rule(1, exclude(1))],
    }));
    expect(slice.dishes).toEqual([]);
    expect(slice.summary).toMatchObject({ categories: ['rice-based'], dishCount: 2, ruleCount: 1 });
    expect(slice.mentionsAnything).toBe(false);
  });

  it('lists the converted parts in order, with their categories and the curry types', () => {
    const categories: CategoryRecord[] = [
      { id: 5, kind: 'base', name: 'rice-based', part_id: 1, created_at: '' },
      { id: 6, kind: 'extra', name: 'liquid', part_id: 4, created_at: '' },
      { id: 7, kind: 'curry', name: 'lentil', part_id: 2, created_at: '' },
    ];
    const reordered = { ...data({ categories }) };
    reordered.parts = [...reordered.parts].reverse();
    expect(buildSlice('hello', reordered).summary.parts).toEqual([
      { id: 1, name: 'Base', capped: false, categories: [{ id: 5, name: 'rice-based' }] },
      { id: 2, name: 'Curry', capped: false, categories: [{ id: 7, name: 'lentil' }] },
      { id: 3, name: 'Subzi', capped: false, categories: [] },
      { id: 4, name: 'Extras', capped: false, categories: [{ id: 6, name: 'liquid' }] },
    ]);
  });

  it('marks the parts a stored cap rule holds to one dish', () => {
    const d = data();
    const caps = capRules(d.parts).map((c, i) => ({ ...c, id: 100 + i, enabled: true, created_at: '' }) as RuleRecord);
    expect(buildSlice('hello', d).summary.parts.map((p) => p.capped)).toEqual([false, false, false, false]);
    expect(buildSlice('hello', { ...d, rules: caps }).summary.parts.map((p) => p.capped)).toEqual([false, true, true, false]);
  });

  it('lists parts that are not the converted four (Main, Side, Dessert) with their categories', () => {
    const parts = [
      { id: 12, name: 'Dessert', position: 2, varied: true, created_at: '' },
      { id: 10, name: 'Main', position: 0, varied: true, created_at: '' },
      { id: 11, name: 'Side', position: 1, varied: true, created_at: '' },
    ];
    const categories: CategoryRecord[] = [
      { id: 20, kind: 'base', name: 'grains', part_id: 10, created_at: '' },
      { id: 21, kind: 'extra', name: 'frozen', part_id: 12, created_at: '' },
    ];
    const library = [dish(1, 'Kulfi', { part_id: 12, category_id: 21 })];
    const slice = buildSlice('any frozen dishes', { library, categories, rules: [], parts, tagGroups: [] });
    expect(slice.summary.parts).toEqual([
      { id: 10, name: 'Main', capped: false, categories: [{ id: 20, name: 'grains' }] },
      { id: 11, name: 'Side', capped: false, categories: [] },
      { id: 12, name: 'Dessert', capped: false, categories: [{ id: 21, name: 'frozen' }] },
    ]);
    // A dish is matched through its stored category too.
    expect(slice.dishes.map((d) => d.id)).toEqual([1]);
  });
});
