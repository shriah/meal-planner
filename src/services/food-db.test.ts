import { beforeEach, describe, expect, it, vi } from 'vitest';
import { is } from '@/planner';
import {
  readLink as readLinkOver, readOwned as readOwnedOver, dayRule, exclusionRule, pairingCategories, ruleDays,
  type DishLink, type LinkKind, type RuleRecord,
} from '@/rules';
import { db, RULE_CLEANUP_NOTICE_ID } from '@/db/client';
import { legacyPartIds, type LegacyParts } from '@/db/parts';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import type { PartRecord } from '@/types/part';
import type { ComponentRecord } from '@/types/component';
import { seedIndianLibrary } from '@/test/indian-library';
import { buildCategoryMap, getBaseCategoryLabel, getExtraCategoryLabel } from '@/lib/category-labels';
import {
  addCategory,
  deleteCategory,
  getCategoriesByPart,
  previewDeleteCategory,
  renameCategory,
} from '@/services/category-db';
import {
  addComponent,
  addRule,
  deleteComponent,
  deleteRule,
  previewDeleteComponent,
  getComponentsByPart,
  getOwnedRule,
  getOwnedRules,
  getRules,
  restoreDefaultRules,
  saveComponent,
  updateComponent,
  updateRule,
} from '@/services/food-db';

// The stored parts, and the converted part of each type, as the library holds them.
let PARTS: PartRecord[] = [];
let P: LegacyParts;
const to = (type: keyof LegacyParts, kind: LinkKind) => ({ part: P[type], kind });
const readLink = (rule: Pick<RuleRecord, 'spec'>) => readLinkOver(rule, PARTS);
const readOwned = (rules: RuleRecord[]) => readOwnedOver(rules, PARTS);

beforeEach(async () => {
  PARTS = (await ensurePartsAndTagGroups()).parts;
  P = legacyPartIds(PARTS);
  await db.components.clear();
  await db.preferences.clear();
  await db.rules.clear();
  await db.categories.clear();
  await db.app_state.clear(); // a seed in an earlier test marked the library started
});

describe('Phase 14 category services', () => {
  it('persists base and extra categories as records and uses IDs in component storage', async () => {
    const riceId = await addCategory({ part_id: P.base, name: 'rice-based' });
    const liquidId = await addCategory({ part_id: P.extra, name: 'liquid' });

    await addComponent({
      name: 'Plain Rice',
      part_id: P.base, tags: {},
      category_id: riceId,
      created_at: '',
    });

    await addComponent({
      name: 'Rasam',
      part_id: P.extra, tags: {},
      category_id: liquidId,
      created_at: '',
    });

    const bases = await getCategoriesByPart(P.base);
    const extras = await getCategoriesByPart(P.extra);
    const storedExtras = await getComponentsByPart(P.extra);

    expect(bases.map((category) => category.id)).toContain(riceId);
    expect(extras.map((category) => category.id)).toContain(liquidId);
    expect(storedExtras[0].category_id).toBe(liquidId);
    expect(storedExtras[0]).not.toHaveProperty('compatible_base_category_ids');
    expect(storedExtras[0]).not.toHaveProperty('compatible_base_types');
  });

  it('rename resolves via labels without stored ID churn', async () => {
    const liquidId = await addCategory({ part_id: P.extra, name: 'liquid' });
    const renamed = 'soupy';

    await renameCategory(liquidId, renamed);

    const categories = await getCategoriesByPart(P.extra);
    const categoriesById = buildCategoryMap(categories);

    expect(getExtraCategoryLabel(categoriesById, liquidId)).toBe(renamed);
    expect(getBaseCategoryLabel(categoriesById, 999_999)).toBe('Deleted base category');
  });

  it('delete normalization strips deleted IDs and clears direct refs, leaving rules for planning to flag', async () => {
    const breadId = await addCategory({ part_id: P.base, name: 'bread-based' });
    const riceId = await addCategory({ part_id: P.base, name: 'rice-based' });
    const condimentId = await addCategory({ part_id: P.extra, name: 'condiment' });

    const rotiId = await addComponent({
      name: 'Roti',
      part_id: P.base, tags: {},
      category_id: breadId,
      created_at: '',
    });

    await addComponent({
      name: 'Pickle',
      part_id: P.extra, tags: {},
      category_id: condimentId,
      created_at: '',
    });

    const mixedVegCurryId = await saveComponent(undefined, {
      name: 'Mixed Veg Curry',
      part_id: P.curry, tags: {},
      created_at: '',
    }, {}, [{ kind: 'add', link: { mode: 'with', target: to('base', 'category'), values: [breadId, riceId], strength: 'always' } }]);

    const choleId = await saveComponent(undefined, {
      name: 'Chole',
      part_id: P.curry, tags: {},
      created_at: '',
    }, {}, [{ kind: 'add', link: { mode: 'with', target: to('base', 'category'), values: [breadId], strength: 'always' } }]);

    await addRule({
      name: 'Bread dinner',
      enabled: true,
      created_at: new Date().toISOString(),
      spec: {
        template: 'require_with',
        params: { when: is('category', breadId), categories: [condimentId], scope: { days: ['friday'], meals: ['dinner'] } },
      },
    });

    await renameCategory(breadId, 'flatbread');
    await deleteCategory(breadId);

    const baseComponent = await db.components.get(rotiId);
    const [extraComponent] = await getComponentsByPart(P.extra);
    const [rule] = (await getRules()).filter((r) => r.owner_component_id === undefined);

    expect(baseComponent).not.toHaveProperty('category_id');
    // Pairings owned by curries drop the deleted category instead of being skipped; one left with
    // no category is removed, so the curry goes with any base.
    expect(pairingCategories((await getOwnedRule(mixedVegCurryId, `with:${P.base}:category`))!)).toEqual([riceId]);
    expect(await getOwnedRule(choleId, `with:${P.base}:category`)).toBeUndefined();
    expect(extraComponent).not.toHaveProperty('compatible_base_category_ids');
    expect(extraComponent).not.toHaveProperty('compatible_base_types');
    // A rule that only applied to the deleted category is removed with it (rule cleanup), not left to be skipped.
    expect(rule).toBeUndefined();
    expect((await db.notices.get(RULE_CLEANUP_NOTICE_ID))?.changed).toContainEqual(expect.objectContaining({ name: 'Bread dinner', reason: 'removed' }));
  });

  it('rename keeps category-ID compatibility stable; delete removes emptied pairings but keeps never-planned curries', async () => {
    const breadId = await addCategory({ part_id: P.base, name: 'bread-based' });
    const riceId = await addCategory({ part_id: P.base, name: 'rice-based' });

    await saveComponent(undefined, {
      name: 'Mixed Veg Curry',
      part_id: P.curry, tags: {},
      created_at: '',
    }, {}, [{ kind: 'add', link: { mode: 'with', target: to('base', 'category'), values: [breadId, riceId], strength: 'always' } }]);
    await saveComponent(undefined, {
      name: 'Never Auto Pick',
      part_id: P.curry, tags: {},
      created_at: '',
    }, { exclude: (c) => exclusionRule(c) });
    await saveComponent(undefined, {
      name: 'Bread Only Curry',
      part_id: P.curry, tags: {},
      created_at: '',
    }, {}, [{ kind: 'add', link: { mode: 'with', target: to('base', 'category'), values: [breadId], strength: 'always' } }]);

    await renameCategory(breadId, 'flatbread');

    const pairedWith = async (name: string) => {
      const curry = (await getComponentsByPart(P.curry)).find((component) => component.name === name)!;
      const rule = await getOwnedRule(curry.id, `with:${P.base}:category`);
      return rule && pairingCategories(rule);
    };
    const neverAuto = (await getComponentsByPart(P.curry)).find((c) => c.name === 'Never Auto Pick')!;
    expect(await pairedWith('Mixed Veg Curry')).toEqual([breadId, riceId]);
    expect(await pairedWith('Bread Only Curry')).toEqual([breadId]);

    await deleteCategory(breadId);

    expect(await pairedWith('Mixed Veg Curry')).toEqual([riceId]);
    expect(await pairedWith('Bread Only Curry')).toBeUndefined();
    expect(await getOwnedRule(neverAuto.id, 'exclude')).toBeDefined();
  });

  it('stores a curry pairing as a rule the curry owns, renamed and deleted with it', async () => {
    const riceId = await addCategory({ part_id: P.base, name: 'rice-based' });
    const curry = { name: 'Sambar', part_id: P.curry, tags: {}, created_at: '' };
    const id = await saveComponent(undefined, curry, {}, [{ kind: 'add', link: { mode: 'with', target: to('base', 'category'), values: [riceId], strength: 'always' } }]);

    const rule = await getOwnedRule(id, `with:${P.base}:category`);
    expect(rule).toMatchObject({
      name: 'Sambar: base pairing',
      enabled: true,
      owner_component_id: id,
      spec: { template: 'pairs_with', params: { match: is('id', id), categories: [riceId] } },
    });
    expect(await db.components.get(id)).not.toHaveProperty('compatible_base_category_ids');

    // Several rules of different types, one of each.
    await saveComponent(id, curry, { exclude: (c) => exclusionRule(c), allowed_days: (c) => dayRule(c, ['sunday']) });
    await saveComponent(id, curry, { allowed_days: (c) => dayRule(c, ['monday']) });
    expect((await getRules()).map((r) => r.spec.template)).toEqual(['pairs_with', 'exclude', 'allowed_days']);
    expect(ruleDays((await getOwnedRule(id, 'allowed_days'))!)).toEqual(['monday']);
    await saveComponent(id, curry, { exclude: null, allowed_days: null });

    expect(await getRules()).toHaveLength(1);
    await updateComponent(id, { name: 'Tiffin Sambar' });
    expect((await getOwnedRule(id, `with:${P.base}:category`))?.name).toBe('Tiffin Sambar: base pairing');

    await saveComponent(id, curry, {}, [{ kind: 'remove', ruleId: rule!.id }]);
    expect(await getOwnedRule(id, `with:${P.base}:category`)).toBeUndefined();

    await saveComponent(id, curry, {}, [{ kind: 'add', link: { mode: 'with', target: to('base', 'category'), values: [riceId], strength: 'always' } }]);
    await deleteComponent(id);
    expect(await getRules()).toEqual([]);
  });

  it('lets subzis own a base pairing and extras own a curry clash, kept in step with renames and deletes', async () => {
    const riceId = await addCategory({ part_id: P.base, name: 'rice-based' });
    const breadId = await addCategory({ part_id: P.base, name: 'bread-based' });
    const dish = (name: string, type: 'curry' | 'subzi' | 'extra') => ({ name, part_id: P[type], tags: {}, created_at: '' });
    const subziId = await saveComponent(undefined, dish('Bhindi', 'subzi'), {}, [{ kind: 'add', link: { mode: 'with', target: to('base', 'category'), values: [riceId], strength: 'always' } }]);
    const curryId = await saveComponent(undefined, dish('Bread Curry', 'curry'), {}, [{ kind: 'add', link: { mode: 'with', target: to('base', 'category'), values: [breadId], strength: 'always' } }]);
    // The curry type soup is a category of the Curry part.
    const soup = await addCategory({ part_id: P.curry, name: 'soup' });
    const extraId = await saveComponent(undefined, dish('Papad', 'extra'), {}, [{ kind: 'add', link: { mode: 'never', target: to('curry', 'category'), values: [soup], strength: 'always' } }]);

    expect(readLink((await getOwnedRule(extraId, `never:${P.curry}:category`))!)?.values).toEqual([soup]);
    await updateComponent(extraId, { name: 'Masala Papad' });
    expect((await getOwnedRule(extraId, `never:${P.curry}:category`))?.name).toBe('Masala Papad: not with these curries');

    // A pairing left with no categories is removed, for curries and subzis alike.
    await deleteCategory(riceId);
    await deleteCategory(breadId);
    expect(await getOwnedRule(subziId, `with:${P.base}:category`)).toBeUndefined();
    expect(await getOwnedRule(curryId, `with:${P.base}:category`)).toBeUndefined();

    await deleteComponent(extraId);
    expect(await getOwnedRule(extraId, `never:${P.curry}:category`)).toBeUndefined();
  });

  it('drops a deleted extra category from a link, and the link when none is left', async () => {
    const liquid = await addCategory({ part_id: P.extra, name: 'Liquid' });
    const crunchy = await addCategory({ part_id: P.extra, name: 'Crunchy' });
    const base = { part_id: P.base, tags: {}, created_at: '' };
    const scope = { days: ['monday' as const], meals: ['lunch' as const] };
    const idli = await saveComponent(undefined, { ...base, name: 'Idli' }, {}, [
      { kind: 'add', link: { mode: 'never', target: to('extra', 'category'), values: [liquid, crunchy], strength: 'moderately', scope } },
    ]);

    await deleteCategory(liquid);
    expect(readLink((await getOwnedRule(idli, `never:${P.extra}:category`))!)).toEqual({ mode: 'never', target: to('extra', 'category'), values: [crunchy], strength: 'moderately', scope });
    await deleteCategory(crunchy);
    expect(await getOwnedRule(idli, `never:${P.extra}:category`)).toBeUndefined();
  });

  it('drops a deleted dish from other dishes\' links, and the link when none is left', async () => {
    const tags = { created_at: '' };
    const idli = await saveComponent(undefined, { ...tags, name: 'Idli', part_id: P.base, tags: {} });
    const dosa = await saveComponent(undefined, { ...tags, name: 'Dosa', part_id: P.base, tags: {} });
    const sambar = await saveComponent(undefined, { ...tags, name: 'Sambar', part_id: P.curry, tags: {} }, {}, [
      { kind: 'add', link: { mode: 'with', target: to('base', 'dish'), values: [idli, dosa], strength: 'sometimes', scope: { days: ['friday'] } } },
    ]);

    await deleteComponent(idli);
    expect(readLink((await getOwnedRule(sambar, `with:${P.base}:dish`))!)).toEqual({ mode: 'with', target: to('base', 'dish'), values: [dosa], strength: 'sometimes', scope: { days: ['friday'] } });
    await deleteComponent(dosa);
    expect(await getOwnedRule(sambar, `with:${P.base}:dish`)).toBeUndefined();
  });

  it('drops a deleted curry or subzi from the conditions of comes-with links, and a link left with an empty part', async () => {
    const tags = { created_at: '' };
    const papad = await saveComponent(undefined, { ...tags, name: 'Papad', part_id: P.extra, tags: {} });
    const sambar = await saveComponent(undefined, { ...tags, name: 'Sambar', part_id: P.curry, tags: {} });
    const rasam = await saveComponent(undefined, { ...tags, name: 'Rasam', part_id: P.curry, tags: {} });
    const beans = await saveComponent(undefined, { ...tags, name: 'Beans Poriyal', part_id: P.subzi, tags: {} });
    const comes = (when: DishLink['when']): DishLink => ({ mode: 'comes', target: to('extra', 'dish'), values: [papad], strength: 'usually', scope: { meals: ['lunch'] }, when });
    const rice = await saveComponent(undefined, { ...tags, name: 'Rice', part_id: P.base, tags: {} }, {}, [
      { kind: 'add', link: comes({ [P.curry]: [sambar, rasam] }) },
      { kind: 'add', link: comes({ [P.curry]: [sambar], [P.subzi]: [beans] }) },
      { kind: 'add', link: comes({ [P.curry]: [rasam], [P.subzi]: [beans] }) },
    ]);
    const [either, both, rasamBeans] = await getOwnedRules(rice);

    await deleteComponent(sambar);
    expect(readLink((await db.rules.get(either.id))!)).toEqual(comes({ [P.curry]: [rasam] }));
    // Losing Sambar must not widen "Sambar and Beans Poriyal" to "Beans Poriyal": the link goes.
    expect(await db.rules.get(both.id)).toBeUndefined();
    expect(await db.rules.get(rasamBeans.id)).toEqual(rasamBeans);

    await deleteComponent(beans);
    expect(await db.rules.get(rasamBeans.id)).toBeUndefined();
    expect(readLink((await db.rules.get(either.id))!)).toEqual(comes({ [P.curry]: [rasam] }));
    await deleteComponent(rasam);
    expect(await getOwnedRules(rice)).toEqual([]);
  });

  it('drops a deleted dish from a condition on any part, not only the curry and subzi', async () => {
    const tags = { created_at: '' };
    const papad = await saveComponent(undefined, { ...tags, name: 'Papad', part_id: P.extra, tags: {} });
    const pickle = await saveComponent(undefined, { ...tags, name: 'Pickle', part_id: P.extra, tags: {} });
    const beans = await saveComponent(undefined, { ...tags, name: 'Beans Poriyal', part_id: P.subzi, tags: {} });
    const link: DishLink = { mode: 'comes', target: to('subzi', 'dish'), values: [beans], strength: 'always', when: { [P.extra]: [papad, pickle] } };
    const rice = await saveComponent(undefined, { ...tags, name: 'Rice', part_id: P.base, tags: {} }, {}, [{ kind: 'add', link }]);
    const [rule] = await getOwnedRules(rice);

    await deleteComponent(papad);
    expect(readLink((await db.rules.get(rule.id))!)).toEqual({ ...link, when: { [P.extra]: [pickle] } });
    await deleteComponent(pickle);
    expect(await db.rules.get(rule.id)).toBeUndefined();
  });

  it('drops a deleted category from every link to categories: curry types, served with and comes with', async () => {
    const tags = { created_at: '' };
    const soup = await addCategory({ part_id: P.curry, name: 'soup' });
    const lentil = await addCategory({ part_id: P.curry, name: 'lentil' });
    const rice = await addCategory({ part_id: P.base, name: 'rice-based' });
    const tiffin = await addCategory({ part_id: P.base, name: 'tiffin' });
    const liquid = await addCategory({ part_id: P.extra, name: 'Liquid' });
    const raita = await saveComponent(undefined, { ...tags, name: 'Raita', part_id: P.extra, tags: {} }, {}, [
      { kind: 'add', link: { mode: 'never', target: to('curry', 'category'), values: [soup, lentil], strength: 'always' } },
      { kind: 'add', link: { mode: 'serve', target: to('base', 'category'), values: [rice, tiffin], strength: 'always' } },
    ]);
    const idli = await saveComponent(undefined, { ...tags, name: 'Idli', part_id: P.base, tags: {} }, {}, [
      { kind: 'add', link: { mode: 'comes', target: to('extra', 'category'), values: [liquid], strength: 'always' } },
    ]);
    const before = await getOwnedRules(raita);

    await deleteCategory(soup);
    await deleteCategory(tiffin);
    expect(readOwned(await getOwnedRules(raita)).links.map((l) => [l.mode, l.values])).toEqual([['never', [lentil]], ['serve', [rice]]]);
    expect((await getOwnedRules(raita)).map((r) => r.id)).toEqual(before.map((r) => r.id));
    await deleteCategory(lentil);
    await deleteCategory(liquid);
    expect(readOwned(await getOwnedRules(raita)).links.map((l) => l.mode)).toEqual(['serve']);
    expect(await getOwnedRules(idli)).toEqual([]);
  });

  it('two comes-with links are saved, edited and removed on their own', async () => {
    const tags = { created_at: '' };
    const coconut = await saveComponent(undefined, { ...tags, name: 'Coconut Chutney', part_id: P.extra, tags: {} });
    const tomato = await saveComponent(undefined, { ...tags, name: 'Tomato Chutney', part_id: P.extra, tags: {} });
    const comes = (values: number[]): DishLink => ({ mode: 'comes', target: to('extra', 'dish'), values, strength: 'always' });
    const idli = await saveComponent(undefined, { ...tags, name: 'Idli', part_id: P.base, tags: {} }, {}, [
      { kind: 'add', link: comes([coconut]) }, { kind: 'add', link: comes([tomato]) },
    ]);
    const stored = await getOwnedRules(idli);
    expect(stored).toHaveLength(2);
    const [first, second] = stored;
    expect(readOwned(stored).links.map((l) => l.ruleId)).toEqual([first.id, second.id]);

    await saveComponent(idli, { ...tags, name: 'Idli', part_id: P.base, tags: {} }, {}, [{ kind: 'update', ruleId: first.id, link: comes([coconut, tomato]) }]);
    expect(readLink((await db.rules.get(first.id))!)?.values).toEqual([coconut, tomato]);
    expect(await db.rules.get(second.id)).toEqual(second);

    await saveComponent(idli, { ...tags, name: 'Idli', part_id: P.base, tags: {} }, {}, [{ kind: 'remove', ruleId: first.id }]);
    expect(await getOwnedRules(idli)).toEqual([second]);
  });

  it('a saved link update switches the rule on', async () => {
    const tags = { created_at: '' };
    const coconut = await saveComponent(undefined, { ...tags, name: 'Coconut Chutney', part_id: P.extra, tags: {} });
    const link: DishLink = { mode: 'comes', target: to('extra', 'dish'), values: [coconut], strength: 'always' };
    const idli = await saveComponent(undefined, { ...tags, name: 'Idli', part_id: P.base, tags: {} }, {}, [{ kind: 'add', link }]);
    const [rule] = await getOwnedRules(idli);
    await db.rules.update(rule.id, { enabled: false });
    await saveComponent(idli, { ...tags, name: 'Idli', part_id: P.base, tags: {} }, {}, [{ kind: 'update', ruleId: rule.id, link: { ...link, strength: 'usually' } }]);
    expect(await db.rules.get(rule.id)).toMatchObject({ enabled: true, created_at: rule.created_at });
  });

  it('deleting a dish keeps every link of the same kind on other dishes', async () => {
    const tags = { created_at: '' };
    const coconut = await saveComponent(undefined, { ...tags, name: 'Coconut Chutney', part_id: P.extra, tags: {} });
    const tomato = await saveComponent(undefined, { ...tags, name: 'Tomato Chutney', part_id: P.extra, tags: {} });
    const pickle = await saveComponent(undefined, { ...tags, name: 'Pickle', part_id: P.extra, tags: {} });
    const comes = (values: number[]): DishLink => ({ mode: 'comes', target: to('extra', 'dish'), values, strength: 'always' });
    const idli = await saveComponent(undefined, { ...tags, name: 'Idli', part_id: P.base, tags: {} }, {}, [
      { kind: 'add', link: comes([coconut]) }, { kind: 'add', link: comes([tomato, pickle]) },
    ]);

    await deleteComponent(pickle);
    expect(readOwned(await getOwnedRules(idli)).links.map((l) => l.values)).toEqual([[coconut], [tomato]]);

    await updateComponent(idli, { name: 'Ghee Idli' });
    expect((await getOwnedRules(idli)).map((r) => r.name)).toEqual(['Ghee Idli: comes with', 'Ghee Idli: comes with']);
    await updateComponent(idli, { name: 'Idli' });
    expect((await getOwnedRules(idli)).map((r) => r.name)).toEqual(['Idli: comes with', 'Idli: comes with']);
  });

  it('restores deleted default rules without touching ones that are still there, edited or not', async () => {
    await seedIndianLibrary();
    const byKey = async (key: string) => (await getRules()).find((r) => r.default_key === key);
    await deleteRule((await byKey('variety'))!.id);
    await deleteRule((await byKey('spacing'))!.id);
    const avoidRare = (await byKey('avoid-rare'))!;
    await updateRule(avoidRare.id, { name: 'My rare wish', enabled: false });
    const before = (await getRules()).length;

    expect(await restoreDefaultRules()).toBe(2);
    expect(await getRules()).toHaveLength(before + 2);
    expect((await byKey('variety'))?.name).toBe('Vary dishes across the week');
    expect(await byKey('avoid-rare')).toMatchObject({ name: 'My rare wish', enabled: false });

    expect(await restoreDefaultRules()).toBe(0);
    expect(await getRules()).toHaveLength(before + 2);
  });
});

describe('restoreDefaultRules and the cap rules', () => {
  const caps = async () => (await getRules()).filter((r) => /^At most one (Curry|Subzi) per meal$/.test(r.name));

  it('adds back a deleted curry cap, and leaves an existing one alone', async () => {
    await seedIndianLibrary();
    const curryCap = (await caps()).find((r) => r.name === 'At most one Curry per meal')!;
    await deleteRule(curryCap.id);
    const before = (await getRules()).length;

    expect(await restoreDefaultRules()).toBe(1);
    expect(await getRules()).toHaveLength(before + 1);
    expect((await caps()).map((r) => r.name).sort()).toEqual(['At most one Curry per meal', 'At most one Subzi per meal']);

    expect(await restoreDefaultRules()).toBe(0);
    expect(await getRules()).toHaveLength(before + 1);
  });

  it('leaves a disabled cap and an edited cap alone, without a duplicate', async () => {
    await seedIndianLibrary();
    const [curryCap, subziCap] = [(await caps()).find((r) => r.name.includes('Curry'))!, (await caps()).find((r) => r.name.includes('Subzi'))!];
    await updateRule(subziCap.id, { enabled: false });
    const edited = { ...curryCap.spec, params: { ...(curryCap.spec.params as object), max: 2 } } as RuleRecord['spec'];
    await updateRule(curryCap.id, { spec: edited });
    const before = (await getRules()).length;

    expect(await restoreDefaultRules()).toBe(0);
    expect(await getRules()).toHaveLength(before);
    expect((await db.rules.get(curryCap.id))?.spec).toEqual(edited);
    expect((await db.rules.get(subziCap.id))?.enabled).toBe(false);
  });
});

describe('saving a dish writes only what it is given', () => {
  // Dishes hold only part_id, category_id and tags (v28): nothing is derived from or into old fields on a save.
  const NOW = '2026-01-01T00:00:00.000Z';
  const dal = (): Omit<ComponentRecord, 'id'> => ({ name: 'Dal', part_id: P.curry, tags: { 1: [1] }, created_at: NOW });
  const partId = async (name: string) => (await db.parts.toArray()).find((p) => p.name === name)!.id;

  it('stores a new dish exactly as given, with no field it was not given', async () => {
    const id = await addComponent(dal());
    expect(await db.components.get(id)).toEqual({ id, ...dal() });
    const saved = await saveComponent(undefined, { ...dal(), name: 'Sambar' });
    expect(await db.components.get(saved)).toEqual({ id: saved, ...dal(), name: 'Sambar' });
  });

  it('updating only notes leaves part_id, category_id and tags exactly as stored', async () => {
    const id = await addComponent(dal());
    // A stored state no form would write: a save that changes none of it must not touch it.
    await db.components.update(id, { part_id: 1234, category_id: 4321, tags: { 99: [1] } });
    const before = (await db.components.get(id))!;
    await updateComponent(id, { notes: 'more garlic' });
    expect(await db.components.get(id)).toEqual({ ...before, notes: 'more garlic' });
  });

  it('a form save with no edits leaves the stored dish as it was', async () => {
    const id = await addComponent(dal());
    await db.components.update(id, { part_id: 1234, category_id: 4321, tags: { 99: [1] } });
    const stored = (await db.components.get(id))!;
    const payload = { ...stored } as Omit<ComponentRecord, 'id'> & { id?: number };
    delete payload.id;
    await saveComponent(id, payload);
    expect(await db.components.get(id)).toEqual(stored);
  });

  it('a save that changes only the name writes only what it was given', async () => {
    const id = await saveComponent(undefined, dal());
    const stored = (await db.components.get(id))!;
    const payload = { ...stored, name: 'Moong Dal' } as Omit<ComponentRecord, 'id'> & { id?: number };
    delete payload.id;
    const update = vi.spyOn(db.components, 'update');
    try {
      await saveComponent(id, payload);
      expect(update).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[0][1]).toEqual(payload);
    } finally {
      update.mockRestore();
    }
    expect(await db.components.get(id)).toEqual({ ...stored, name: 'Moong Dal' });
  });

  it('a dish moved to a new Dessert part keeps its tags', async () => {
    const id = await saveComponent(undefined, dal());
    const stored = (await db.components.get(id))!;
    const dessert = await db.parts.add({ name: 'Dessert', position: 4, varied: false, created_at: '' } as PartRecord) as number;
    try {
      await saveComponent(id, { ...stored, part_id: dessert });
      const moved = (await db.components.get(id))!;
      expect(moved).toEqual({ ...stored, part_id: dessert });
      expect((await getComponentsByPart(dessert)).map((c) => c.id)).toEqual([id]);
      expect(await getComponentsByPart(P.curry)).toEqual([]);
    } finally {
      await db.parts.delete(dessert);
    }
  });

  it('addCategory stores the part it is given', async () => {
    const extra = await db.categories.get(await addCategory({ part_id: P.extra, name: 'pickle' }));
    const base = await db.categories.get(await addCategory({ part_id: P.base, name: 'millet' }));
    expect(extra?.part_id).toBe(await partId('Extras'));
    expect(base?.part_id).toBe(await partId('Base'));
  });

  it('deleting a category clears category_id on the dishes in it and writes no other dish', async () => {
    const rice = await addCategory({ part_id: P.base, name: 'rice-based' });
    const bread = await addCategory({ part_id: P.base, name: 'bread-based' });
    const inRice = await addComponent({ name: 'Rice', part_id: P.base, category_id: rice, tags: {}, created_at: NOW });
    const inBread = await addComponent({ name: 'Roti', part_id: P.base, category_id: bread, tags: {}, created_at: NOW });
    const put = vi.spyOn(db.components, 'put');
    try {
      await deleteCategory(rice);
      expect(put).not.toHaveBeenCalled();
    } finally {
      put.mockRestore();
    }
    expect(await db.components.get(inRice)).toEqual({ id: inRice, name: 'Rice', part_id: P.base, tags: {}, created_at: NOW });
    expect((await db.components.get(inBread))?.category_id).toBe(bread);
  });
});

describe('deleting a dish or category cleans the rules that name it', () => {
  const addShared = async (rule: object) => (await db.rules.add({ enabled: true, created_at: '', ...rule } as never)) as number;
  const dish = async (name: string, part_id: number, extra: Partial<ComponentRecord> = {}) =>
    (await db.components.add({ name, part_id, tags: {}, created_at: '', ...extra } as never)) as number;

  it('a shared rule loses a deleted dish, and is deleted when it names no other', async () => {
    const a = await dish('Idli', P.base);
    const b = await dish('Dosa', P.base);
    const list = await addShared({ name: 'Never', spec: { template: 'exclude', params: { match: { field: 'id', op: 'in', value: [a, b] } } } });
    const only = await addShared({ name: 'Never idli', spec: { template: 'exclude', params: { match: is('id', a) } } });
    const result = await deleteComponent(a);
    expect(((await db.rules.get(list))!.spec.params as { match: { value: number[] } }).match.value).toEqual([b]);
    expect(await db.rules.get(only)).toBeUndefined();
    expect(result).toEqual({ changed: [{ id: list, name: 'Never' }], removed: [{ id: only, name: 'Never idli' }], switchedOff: [] });
  });

  it('a rule that asks follows the decision; previewDeleteComponent lists it but not the dish\'s own rules', async () => {
    const a = await dish('Idli', P.base);
    const ask = await addShared({ name: 'Idli every day', spec: { template: 'require', params: { match: is('id', a) } } });
    await db.rules.add({ name: 'Own', enabled: true, created_at: '', owner_component_id: a, spec: { template: 'require', params: { match: is('id', a) } } } as never);
    expect(await previewDeleteComponent(a)).toEqual([{ ruleId: ask, name: 'Idli every day' }]);
    await deleteComponent(a, { [ask]: 'modify' });
    expect(await db.rules.get(ask)).toMatchObject({ enabled: false });
    expect(await db.rules.where('owner_component_id').equals(a).count()).toBe(0);
  });

  it('a shared rule loses a deleted category, and previewDeleteCategory lists a pairing that would ask', async () => {
    const cat = await addCategory({ part_id: P.base, name: 'rice' });
    const other = await addCategory({ part_id: P.base, name: 'wheat' });
    const rule = await addShared({ name: 'No grains', spec: { template: 'exclude', params: { match: { field: 'category', op: 'in', value: [cat, other] } } } });
    const pair = await addShared({ name: 'Pairs', spec: { template: 'pairs_with', params: { match: { field: 'frequency', op: 'eq', value: 'rare' }, categories: [cat] } } });
    expect(await previewDeleteCategory(cat)).toEqual([{ ruleId: pair, name: 'Pairs' }]);
    await deleteCategory(cat, { [pair]: 'modify' });
    expect(((await db.rules.get(rule))!.spec.params as { match: { value: number[] } }).match.value).toEqual([other]);
    expect(await db.rules.get(pair)).toMatchObject({ enabled: false });
  });
});
