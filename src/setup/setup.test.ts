import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { seedIndianLibrary } from '@/test/indian-library';
import { describeSpec, libraryNames, type RuleRecord } from '@/rules';
import { deleteCategory, renameCategory } from '@/services/category-db';
import { addRule, deleteComponent, deleteRule, updateRule } from '@/services/food-db';
import { readLibrary } from '@/services/library-rows';
import { deletePart } from '@/services/parts-edit';
import { getSetupState, saveSetup, skipSetup, trySetup } from '@/services/setup-db';
import { is } from '@/planner';
import { answersFor, askedSteps, isMissing, fishTag, MEAT_OFTEN, SETUP_STEPS, type Answers, type SetupLibrary } from './questions';
import { NO_LIBRARY } from '@/cuisines/add-cuisines';
import { setupLibrary } from './library';
import { setupRules } from './rules';

const library = async (): Promise<SetupLibrary> => setupLibrary(await readLibrary());
const questionIds = (lib: SetupLibrary, answers: Answers) => askedSteps(lib, answers).flatMap((s) => s.questions.map((q) => q.question.id));
const setupStored = async (): Promise<RuleRecord[]> => (await db.rules.toArray()).filter((r) => r.setup_key !== undefined);
const setupRule = async (key: string) => (await setupStored()).find((r) => r.setup_key === key);
const names = async () => (await setupStored()).map((r) => r.name).sort();

let lib: SetupLibrary;
const category = (name: string) => lib.categories.find((c) => c.name === name)!;
const dish = (name: string) => lib.dishes.find((d) => d.name === name)!;

beforeEach(async () => {
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
  await seedIndianLibrary();
  lib = await library();
});

describe('the questions', () => {
  it('starts an Indian library with tiffin, rice and breads, and takes nobody for a vegetarian', () => {
    expect(answersFor(lib, {}).diet).toBeUndefined();
    const answers = answersFor(lib, { diet: ['veg'] });
    expect(answers['main-breakfast']).toEqual([String(category('other').id)]);
    expect(answers['main-lunch']).toEqual([String(category('rice-based').id)]);
    expect(answers['main-dinner']).toEqual([String(category('bread-based').id)]);
    expect(setupRules(lib, answers).map((r) => r.name)).toEqual([
      'No meat, fish or egg', 'Rice only at lunch', 'Breads only at dinner', 'Tiffin only at breakfast',
      'Curry at lunch and dinner', 'Subzi at lunch', 'No curry at breakfast', 'No subzi at breakfast or dinner',
    ]);
  });

  it('asks about meat, fish and vegetarian days only of a household that eats them', () => {
    expect(questionIds(lib, answersFor(lib, {}))).not.toContain('veg-days');
    expect(questionIds(lib, answersFor(lib, { diet: ['veg'] }))).not.toContain('veg-days');
    expect(questionIds(lib, answersFor(lib, { diet: ['veg'] }))).not.toContain('meat-often');
    expect(questionIds(lib, answersFor(lib, { diet: ['egg'] }))).toContain('veg-days');
    expect(questionIds(lib, answersFor(lib, { diet: ['egg'] }))).not.toContain('meat-often');
    expect(questionIds(lib, answersFor(lib, { diet: ['all'] }))).toEqual(expect.arrayContaining(['veg-days', 'meat-often', 'fish-often']));
  });

  it('lets a household that eats meat choose which, and leaves the others out of everything after', () => {
    const question = (answers: Answers, id: string) => askedSteps(lib, answers).flatMap((st) => st.questions).find((q) => q.question.id === id);
    const offered = question({ diet: ['all'] }, 'proteins')!.choices;
    expect(offered.map((c) => c.label)).toEqual(['Fish', 'Chicken', 'Mutton', 'Egg']);
    expect(question({ diet: ['egg'] }, 'proteins')).toBeUndefined();
    const eating = (...names: string[]) => answersFor(lib, { diet: ['all'], proteins: offered.filter((c) => names.includes(c.label)).map((c) => c.id) });
    const diet = (answers: Answers) => setupRules(lib, answers).find((r) => r.setup_key === 'diet')?.name;

    expect(diet(eating('Chicken', 'Egg'))).toBe('No fish or mutton');
    expect(diet(eating('Fish', 'Chicken', 'Mutton', 'Egg'))).toBeUndefined();
    const never = question(eating('Chicken'), 'never')!.choices.map((c) => c.label);
    expect(never).toContain('Chicken Curry');
    expect(never).not.toContain('Egg Curry');
    // Fish is asked about only beside another meat, and "No fish" is no answer once it was chosen.
    expect(question(eating('Chicken'), 'fish-often')).toBeUndefined();
    expect(question(eating('Fish'), 'fish-often')).toBeUndefined();
    expect(question(eating('Fish', 'Chicken'), 'fish-often')!.choices.map((c) => c.id)).toEqual(['once', 'twice', 'any']);
    expect(question(eating('Egg'), 'meat-often')).toBeUndefined();
  });

  it('replaces the rule when other proteins are chosen on the next run, and asks somebody never asked', async () => {
    const offered = askedSteps(lib, { diet: ['all'] }).flatMap((st) => st.questions).find((q) => q.question.id === 'proteins')!;
    const id = (label: string) => offered.choices.find((c) => c.label === label)!.id;
    expect(isMissing(lib, answersFor(lib, {}, { diet: ['all'] }), offered.question)).toBe(true);
    await saveSetup(lib, answersFor(lib, { diet: ['all'], proteins: [id('Chicken')] }));
    expect((await setupRule('diet'))!.name).toBe('No fish, mutton or egg');
    const { setup_answers } = await getSetupState();
    await saveSetup(lib, answersFor(lib, { proteins: [id('Chicken'), id('Fish')] }, setup_answers));
    expect((await setupStored()).filter((r) => r.setup_key === 'diet').map((r) => r.name)).toEqual(['No mutton or egg']);
  });

  it('asks for the days of a meal not eaten at home only once the meal is chosen, and nothing else about a meal never eaten', () => {
    expect(questionIds(lib, answersFor(lib, {}))).not.toContain('skip-breakfast');
    const weekdays = answersFor(lib, { skip: ['breakfast'] });
    expect(weekdays['skip-breakfast']).toEqual(['monday', 'tuesday', 'wednesday', 'thursday', 'friday']);
    expect(questionIds(lib, weekdays)).toEqual(expect.arrayContaining(['skip-breakfast', 'main-breakfast', 'with-breakfast']));
    expect(setupRules(lib, weekdays).find((r) => r.setup_key === 'skip:breakfast')).toMatchObject({
      name: 'No breakfast on weekdays',
      spec: { template: 'skip_meal', params: { scope: { meals: ['breakfast'], days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] } } },
    });

    const never = answersFor(lib, { skip: ['breakfast'], 'skip-breakfast': ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] });
    expect(questionIds(lib, never)).not.toContain('main-breakfast');
    expect(setupRules(lib, never).find((r) => r.setup_key === 'skip:breakfast')).toMatchObject({ name: 'No breakfast', spec: { params: { scope: { meals: ['breakfast'] } } } });
    // No day chosen: nothing is skipped.
    expect(setupRules(lib, answersFor(lib, { skip: ['lunch'], 'skip-lunch': [] })).some((r) => r.setup_key.startsWith('skip'))).toBe(false);
  });

  it('counts only the meals left for how often and for a region', () => {
    const south = `${lib.tagGroups.find((g) => g.legacy === 'regional')!.id}:1`;
    const min = (answers: Answers, key: string) => (setupRules(lib, answersFor(lib, answers)).find((r) => r.setup_key === key)?.spec.params as { min?: number } | undefined)?.min;
    expect(min({ region: [south] }, 'region')).toBe(25); // 42 varied dishes
    expect(min({ region: [south], skip: ['lunch'], 'skip-lunch': ['saturday', 'sunday'] }, 'region')).toBe(22); // 36
    // Curry goes with lunch and dinner only: with both skipped on five days, meat has two days left.
    const out = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
    expect(min({ diet: ['all'], 'meat-often': ['often'], skip: ['lunch', 'dinner'], 'skip-lunch': out, 'skip-dinner': out }, 'meat-often')).toBe(2);
  });

  it('never asks for more fish than meat and fish together, nor more meat than there are days for it', () => {
    const fish = (answers: Answers) => SETUP_STEPS.flatMap((s) => s.questions).find((q) => q.id === 'fish-often')!.choices(lib, answers).map((c) => c.id);
    expect(fish({ diet: ['all'], 'meat-often': ['once'] })).toEqual(['never', 'once', 'any']);
    expect(fish({ diet: ['all'], 'meat-often': ['some'] })).toEqual(['never', 'once', 'twice', 'any']);
    // Fish twice a week is let go when meat and fish drop to once.
    expect(answersFor(lib, { diet: ['all'], 'meat-often': ['once'], 'fish-often': ['twice'] })['fish-often']).toEqual(['any']);

    const often = MEAT_OFTEN.find((o) => o.id === 'often')!;
    const answers = answersFor(lib, { diet: ['all'], 'veg-days': ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'], 'meat-often': [often.id] });
    expect(setupRules(lib, answers).find((r) => r.setup_key === 'meat-often')!.spec.params).toMatchObject({ min: 2, max: often.max });
    const allVeg = answersFor(lib, { diet: ['all'], 'veg-days': ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] });
    expect(questionIds(lib, allVeg)).not.toContain('meat-often');
  });

  it('offers only regions with enough dishes, and dishes the diet allows, once per name', () => {
    const choices = (id: string, answers: Answers) => SETUP_STEPS.flatMap((s) => s.questions).find((q) => q.id === id)!.choices(lib, answers).map((c) => c.label);
    expect(choices('region', {})).toEqual(['A mix of everything', 'Mostly South Indian', 'Mostly North Indian']);
    expect(choices('never', { diet: ['veg'] })).not.toContain('Chicken Curry');
    expect(choices('never', { diet: ['all'] })).toContain('Chicken Curry');
    expect(choices('never', {}).filter((l) => l === 'Sambar')).toHaveLength(1);
    const rule = setupRules(lib, answersFor(lib, { never: [String(dish('Sambar').id)] })).find((r) => r.setup_key === 'never')!;
    expect(rule.spec.params).toMatchObject({ match: { field: 'id', op: 'in', value: lib.dishes.filter((d) => d.name === 'Sambar').map((d) => d.id) } });
  });

  it('reads as plain words on the Rules page', () => {
    const answers = answersFor(lib, { diet: ['all'], 'fish-often': ['once'], region: [`${lib.tagGroups.find((g) => g.legacy === 'regional')!.id}:1`] });
    const text = setupRules(lib, answers).map((r) => describeSpec(r.spec, libraryNames({ dishes: [...lib.dishes], categories: [...lib.categories], parts: [...lib.parts], tagGroups: [...lib.tagGroups] })));
    expect(text).toContain('Dishes whose Protein is fish: at least 1 per week');
    expect(text).toContain('Always include curries at lunch or dinner');
    expect(text.join('\n')).not.toMatch(/#\d/);
  });
});

describe('a library that lost what a question needs', () => {
  it('goes by the renamed category, and leaves out a deleted one', async () => {
    await renameCategory(category('other').id, 'Morning tiffin');
    await deleteCategory(category('bread-based').id);
    lib = await library();
    const main = askedSteps(lib, {}).find((s) => s.step.id === 'meals')!.questions.find((q) => q.question.id === 'main-breakfast')!;
    expect(main.choices.map((c) => c.label).sort()).toEqual(['Morning tiffin', 'Rice']);
    // The starting answer named a category that is gone: no preference.
    expect(answersFor(lib, {})['main-dinner']).toEqual([]);
  });

  it('leaves out a deleted part', async () => {
    const subzi = lib.parts.find((p) => p.legacy === 'subzi')!.id;
    await db.components.where('part_id').equals(subzi).delete();
    await deletePart(subzi);
    lib = await library();
    const answers = answersFor(lib, {});
    expect(askedSteps(lib, answers).find((s) => s.step.id === 'meals')!.questions.find((q) => q.question.id === 'with-lunch')!.choices.map((c) => c.label)).toEqual(['Curry']);
    expect(setupRules(lib, answers).map((r) => r.setup_key).filter((k) => k.startsWith('with'))).toHaveLength(2);
  });

  it('leaves out questions about deleted tags and tag groups', async () => {
    const group = (legacy: string) => lib.tagGroups.find((g) => g.legacy === legacy)!;
    await db.tag_groups.update(group('dietary').id, { values: group('dietary').values.filter((v) => v.name !== 'eggetarian') });
    lib = await library();
    // "No egg" cannot be kept without the egg tag, so vegetarian is not offered, nor are vegetarian days.
    expect(askedSteps(lib, { diet: ['all'] }).find((s) => s.step.id === 'diet')!.questions.map((q) => [q.question.id, q.choices.map((c) => c.id)])).toEqual([['diet', ['egg', 'all']], ['proteins', [1, 2, 3].map((v) => `${group('protein').id}:${v}`)]]);
    await db.tag_groups.delete(group('dietary').id);
    await db.tag_groups.delete(group('regional').id);
    lib = await library();
    expect(askedSteps(lib, answersFor(lib, {})).map((s) => s.step.id)).toEqual(['cuisine', 'meals', 'never']);
  });

  it('asks of an empty library only which cuisines to add', () => {
    const empty = setupLibrary({ ...NO_LIBRARY, cuisines: ['own'] });
    expect(askedSteps(empty, answersFor(empty, {})).map((s) => s.step.id)).toEqual(['cuisine']);
    expect(setupRules(empty, answersFor(empty, {}))).toEqual([]);
  });
});

describe('saving', () => {
  it('replaces the meal rules the seed started with, and keeps everything else', async () => {
    const before = await db.rules.toArray();
    const rice = String(category('rice-based').id);
    await saveSetup(lib, answersFor(lib, { 'main-dinner': [rice] }));
    const after = await db.rules.toArray();
    expect(await names()).toEqual(expect.arrayContaining(['Rice only at lunch and dinner', 'No breads', 'Tiffin only at breakfast']));
    expect(after.some((r) => r.name === 'Rice-based: lunch only')).toBe(false);
    const others = (rules: RuleRecord[]) => rules.filter((r) => r.setup_key === undefined);
    expect(others(after)).toEqual(others(before));
    expect((await getSetupState()).setup).toBe('done');
    expect((await getSetupState()).setup_answers?.['main-dinner']).toEqual([rice]);
  });

  it('changes nothing when run again with the same answers', async () => {
    await saveSetup(lib, answersFor(lib, {}));
    const once = await db.rules.toArray();
    const { setup_answers } = await getSetupState();
    await saveSetup(lib, answersFor(lib, {}, setup_answers));
    expect(await db.rules.toArray()).toEqual(once);
  });

  it('replaces its own untouched rules on a second run, never a hand-written one', async () => {
    const mine = { name: 'No Idli', enabled: true, created_at: '', spec: { template: 'exclude', params: { match: is('id', dish('Idli').id) } } } as const;
    const id = await addRule(mine);
    await saveSetup(lib, answersFor(lib, { diet: ['all'], 'meat-often': ['often'] }));
    expect(await names()).toContain('Meat or fish 4 to 5 times a week');
    await saveSetup(lib, answersFor(lib, { diet: ['veg'] }));
    expect(await names()).toContain('No meat, fish or egg');
    expect(await setupRule('meat-often')).toBeUndefined();
    expect(await db.rules.get(id)).toEqual({ ...mine, id });
  });

  it('leaves alone a setup rule that was edited, renamed or switched off since', async () => {
    const answers = { diet: ['all'], 'meat-often': ['some'], 'fish-often': ['once'], never: [String(dish('Kadhi').id)] };
    await saveSetup(lib, answersFor(lib, answers));
    const meat = (await setupRule('meat-often'))!;
    await updateRule(meat.id, { name: meat.name, spec: { template: 'limit', params: { match: is('tags', '1:2'), per: 'week', max: 1 } } });
    await updateRule((await setupRule('fish-often'))!.id, { enabled: false });
    await updateRule((await setupRule('never'))!.id, { name: 'Kadhi is out' });
    const touched = await Promise.all(['meat-often', 'fish-often', 'never'].map(setupRule));

    const { kept } = await saveSetup(lib, answersFor(lib, { diet: ['all'], 'meat-often': ['often'], 'fish-often': ['twice'] }));

    expect(kept.map((r) => r.setup_key).sort()).toEqual(['fish-often', 'meat-often', 'never']);
    expect(await Promise.all(['meat-often', 'fish-often', 'never'].map(setupRule))).toEqual(touched);
    expect((await setupStored()).filter((r) => r.setup_key === 'meat-often')).toHaveLength(1);
  });

  it('does not take a save that changed nothing, or a clean-up after a delete, for an edit', async () => {
    await saveSetup(lib, answersFor(lib, { never: [String(dish('Kadhi').id), String(dish('Rajma').id)] }));
    const never = (await setupRule('never'))!;
    await updateRule(never.id, { name: never.name, spec: structuredClone(never.spec) });
    expect(await setupRule('never')).toEqual(never);
    await deleteComponent(dish('Kadhi').id);
    expect((await setupRule('never'))!.setup_edited).toBeUndefined();
    lib = await library();
    await saveSetup(lib, answersFor(lib, {}, { never: [] }));
    expect(await setupRule('never')).toBeUndefined();
  });

  it('leaves the rules and answers of a skipped step as they were', async () => {
    await saveSetup(lib, answersFor(lib, { diet: ['egg'] }));
    await deleteRule((await setupRule(`without:${lib.parts[1].id}`))!.id);
    const before = await db.rules.toArray();
    const { setup_answers } = await getSetupState();
    const skipped = new Set(['diet', 'meals', 'often', 'region', 'never']);
    await saveSetup(lib, answersFor(lib, { diet: ['all'] }, setup_answers, skipped), skipped);
    expect(await db.rules.toArray()).toEqual(before);
    expect((await getSetupState()).setup_answers).toEqual(setup_answers);
  });

  it('keeps the seed\'s meal rules when the meals are skipped the first time', async () => {
    const skipped = new Set(['meals']);
    await saveSetup(lib, answersFor(lib, { diet: ['veg'] }, {}, skipped), skipped);
    expect(await names()).toEqual(['Bread-based: dinner only', 'No meat, fish or egg', 'Other: breakfast and dinner', 'Rice-based: lunch only']);
  });

  it('does not add a rule the person already wrote', async () => {
    await addRule({ name: 'My lunch subzi', enabled: true, created_at: '', spec: { template: 'require', params: { match: is('part', lib.parts[2].id), scope: { meals: ['lunch'] } } } });
    await saveSetup(lib, answersFor(lib, {}));
    expect(await setupRule(`with:${lib.parts[2].id}`)).toBeUndefined();
  });
});

describe('the trial week', () => {
  it('breaks nothing with the starting answers, and writes nothing', async () => {
    const before = await db.rules.toArray();
    expect((await trySetup(setupRules(lib, answersFor(lib, { diet: ['veg'] })), new Set())).broken).toEqual([]);
    expect(await db.rules.toArray()).toEqual(before);
  });

  it('names a hand-written rule that stands in the way', async () => {
    const id = await addRule({ name: 'Never fish here', enabled: true, created_at: '', spec: { template: 'exclude', params: { match: is('tags', fishTag(lib)!) } } });
    const wanted = setupRules(lib, answersFor(lib, { diet: ['all'], 'fish-often': ['once'] }));
    const { broken } = await trySetup(wanted, new Set());
    expect(broken).toHaveLength(1);
    expect(['Never fish here', 'Fish at least once a week']).toContain(broken[0].name);
    expect(await db.rules.get(id)).toBeDefined();
  });
});

describe('whether setup is offered', () => {
  it('waits on a library just created, and remembers a skip', async () => {
    expect((await getSetupState()).setup).toBe('pending');
    await skipSetup();
    expect((await getSetupState()).setup).toBe('skipped');
    await seedIndianLibrary();
    expect((await getSetupState()).setup).toBe('skipped');
  });

  it('does not wait on a library that existed before, and closing setup there writes nothing', async () => {
    await db.app_state.put({ id: 'app', initialised: true });
    await seedIndianLibrary();
    expect((await getSetupState()).setup).toBeUndefined();
    await skipSetup();
    expect(await db.app_state.get('app')).toEqual({ id: 'app', initialised: true });
  });

  it('is not forgotten when setup was done and a later run is closed', async () => {
    await saveSetup(lib, answersFor(lib, {}));
    await skipSetup();
    expect((await getSetupState()).setup).toBe('done');
  });
});
