import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { markInitialised } from '@/db/app-state';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import { seedIndianLibrary } from '@/test/indian-library';
import type { ComponentRecord } from '@/types/component';
import { getTagGroups } from '@/services/parts-db';
import {
  addTagGroup, addTagValue, deleteTagGroup, deleteTagValue, previewDeleteTagGroup, previewDeleteTagValue, renameTagGroup, renameTagValue, setTagGroupMultiple,
} from '@/services/tag-groups-db';

const dish = (id: number, extra: Partial<ComponentRecord> = {}) =>
  ({ id, name: `Dish ${id}`, part_id: 1, tags: {}, created_at: '', ...extra }) as ComponentRecord;

beforeEach(async () => {
  await Promise.all([db.components.clear(), db.tag_groups.clear(), db.parts.clear(), db.app_state.clear()]);
  await ensurePartsAndTagGroups();
});

describe('tag groups', () => {
  it('adds a group last, renames it and refuses a blank or repeated name', async () => {
    const before = (await getTagGroups()).length;
    const id = await addTagGroup({ name: '  Spice level ', multiple: false });
    const groups = await getTagGroups();
    expect(groups).toHaveLength(before + 1);
    expect(groups.at(-1)).toMatchObject({ id, name: 'Spice level', multiple: false, values: [], position: before });
    await renameTagGroup(id, 'Heat');
    expect((await db.tag_groups.get(id))?.name).toBe('Heat');
    await expect(renameTagGroup(id, ' ')).rejects.toThrow('A tag group needs a name');
    await expect(addTagGroup({ name: 'dietary', multiple: true })).rejects.toThrow('There is already a tag group called dietary');
    await expect(renameTagGroup(id, 'Protein')).rejects.toThrow('There is already a tag group called Protein');
  });

  it('gives values max+1 within the group, and renames them', async () => {
    const g = await addTagGroup({ name: 'Spice level', multiple: true });
    expect(await addTagValue(g, 'Mild')).toBe(1);
    expect(await addTagValue(g, 'Medium')).toBe(2);
    expect(await addTagValue(g, 'Hot')).toBe(3);
    await deleteTagValue(g, 2);
    expect(await addTagValue(g, 'Fiery')).toBe(4);
    await renameTagValue(g, 3, 'Very hot');
    expect((await db.tag_groups.get(g))?.values).toEqual([{ id: 1, name: 'Mild' }, { id: 3, name: 'Very hot' }, { id: 4, name: 'Fiery' }]);
    await expect(addTagValue(g, 'mild')).rejects.toThrow('There is already a value called mild');
    await expect(renameTagValue(g, 9, 'X')).rejects.toThrow('That value no longer exists');
  });

  it('removes a deleted value from the dishes that hold it, and writes no other dish', async () => {
    const g = await addTagGroup({ name: 'Spice level', multiple: true });
    for (const n of ['Mild', 'Medium', 'Hot']) await addTagValue(g, n);
    await db.components.bulkAdd([dish(1, { tags: { [g]: [1, 2] } }), dish(2, { tags: { [g]: [2] } }), dish(3, { tags: { [g]: [3] } }), dish(4)]);
    const untouched = { three: await db.components.get(3), four: await db.components.get(4) };
    await deleteTagValue(g, 2);
    expect((await db.components.get(1))?.tags).toEqual({ [g]: [1] });
    expect((await db.components.get(2))?.tags).toEqual({});
    expect(await db.components.get(3)).toEqual(untouched.three);
    expect(await db.components.get(4)).toEqual(untouched.four);
    expect((await db.tag_groups.get(g))?.values.map((v) => v.id)).toEqual([1, 3]);
  });

  it('removes a deleted converted value from the dishes that hold it, writing nothing else', async () => {
    const dietary = (await getTagGroups()).find((x) => x.legacy === 'dietary')!;
    const nonVeg = dietary.values.find((v) => v.name === 'non-veg')!;
    const veg = dietary.values.find((v) => v.name === 'veg')!;
    await db.components.bulkAdd([dish(1, { tags: { [dietary.id]: [veg.id, nonVeg.id] } }), dish(2, { tags: { [dietary.id]: [veg.id] } })]);
    await deleteTagValue(dietary.id, nonVeg.id);
    expect(await db.components.get(1)).toEqual(dish(1, { tags: { [dietary.id]: [veg.id] } }));
    expect(await db.components.get(2)).toEqual(dish(2, { tags: { [dietary.id]: [veg.id] } }));
  });

  it('refuses turning multiple off while a dish holds two values, naming how many', async () => {
    const g = await addTagGroup({ name: 'Spice level', multiple: true });
    await addTagValue(g, 'Mild');
    await addTagValue(g, 'Hot');
    await db.components.bulkAdd([dish(1, { tags: { [g]: [1, 2] } }), dish(2, { tags: { [g]: [1, 2] } }), dish(3, { tags: { [g]: [1] } })]);
    await expect(setTagGroupMultiple(g, false)).rejects.toThrow('2 dishes have more than one Spice level');
    expect((await db.tag_groups.get(g))?.multiple).toBe(true);
    await db.components.update(2, { tags: { [g]: [1] } });
    await expect(setTagGroupMultiple(g, false)).rejects.toThrow('1 dish has more than one Spice level');
    await db.components.update(1, { tags: { [g]: [2] } });
    await setTagGroupMultiple(g, false);
    expect((await db.tag_groups.get(g))?.multiple).toBe(false);
    await setTagGroupMultiple(g, true);
    expect((await db.tag_groups.get(g))?.multiple).toBe(true);
  });

  it('deletes a user-made group and takes it off every dish', async () => {
    const g = await addTagGroup({ name: 'Spice level', multiple: true });
    await addTagValue(g, 'Mild');
    const dietary = (await getTagGroups()).find((x) => x.legacy === 'dietary')!;
    await db.components.bulkAdd([dish(1, { tags: { [g]: [1], [dietary.id]: [1] } }), dish(2)]);
    await deleteTagGroup(g);
    expect(await db.tag_groups.get(g)).toBeUndefined();
    expect((await db.components.get(1))?.tags).toEqual({ [dietary.id]: [1] });
  });

  it('deletes a converted group, takes it off every dish, and reopening does not bring it back', async () => {
    const groups = await getTagGroups();
    const dietary = groups.find((x) => x.legacy === 'dietary')!;
    const protein = groups.find((x) => x.legacy === 'protein')!;
    await db.components.bulkAdd([
      dish(1, { tags: { [dietary.id]: [1, 2], [protein.id]: [3] } }),
      dish(2, { tags: { [dietary.id]: [] } }),
      dish(3, { tags: { [protein.id]: [1] } }),
    ]);
    await deleteTagGroup(dietary.id);
    expect(await db.tag_groups.get(dietary.id)).toBeUndefined();
    expect((await db.components.toArray()).map((c) => c.tags)).toEqual([{ [protein.id]: [3] }, {}, { [protein.id]: [1] }]);

    // Only the first-run flag (the app sets it when it seeds) can keep the library from being new again once it is empty.
    await db.components.clear();
    await db.parts.clear();
    for (const g of await getTagGroups()) await deleteTagGroup(g.id);
    await markInitialised();
    db.close();
    await db.open();
    await seedIndianLibrary();
    await ensurePartsAndTagGroups();
    expect(await getTagGroups()).toEqual([]);
    expect(await db.parts.count()).toBe(0);
    expect(await db.components.count()).toBe(0);
  });

  it('never reuses the id of a deleted value, even the largest', async () => {
    const g = await addTagGroup({ name: 'Spice level', multiple: true });
    for (const n of ['Mild', 'Medium', 'Hot']) await addTagValue(g, n);
    await deleteTagValue(g, 3);
    expect(await addTagValue(g, 'Fiery')).toBe(4);
    await deleteTagValue(g, 4);
    expect(await addTagValue(g, 'Scorching')).toBe(5);
  });

  it('gives a converted group a new id beyond its old list, so it is never read as an old value', async () => {
    const dietary = (await getTagGroups()).find((x) => x.legacy === 'dietary')!;
    const last = dietary.values.at(-1)!;
    await deleteTagValue(dietary.id, last.id);
    const id = await addTagValue(dietary.id, 'Pescatarian-ish');
    expect(id).toBeGreaterThan(dietary.values.length);
  });
});

describe('deleting a tag group or value cleans the rules that name it', () => {
  const tagRule = (name: string, value: string[]) =>
    ({ name, enabled: true, created_at: '', spec: { template: 'exclude', params: { match: { field: 'tags', op: 'hasAny', value } } } }) as never;
  const matchOf = async (id: number) => ((await db.rules.get(id))!.spec.params as { match: { value: string[] } }).match.value;

  beforeEach(async () => {
    await Promise.all([db.rules.clear(), db.notices.clear()]);
  });

  it('a tag group takes every value of it out of a rule, and deletes a rule left with none', async () => {
    const g = await addTagGroup({ name: 'Spice level', multiple: true });
    const mixed = (await db.rules.add(tagRule('Mixed', [`${g}:1`, `${g}:2`, '1:1']))) as number;
    const only = (await db.rules.add(tagRule('Only', [`${g}:1`, `${g}:3`]))) as number;
    const result = await deleteTagGroup(g);
    expect(await matchOf(mixed)).toEqual(['1:1']);
    expect(await db.rules.get(only)).toBeUndefined();
    expect(result).toEqual({ changed: [{ id: mixed, name: 'Mixed' }], removed: [{ id: only, name: 'Only' }], switchedOff: [] });
  });

  it('a tag value takes only that value out', async () => {
    const g = await addTagGroup({ name: 'Spice level', multiple: true });
    await addTagValue(g, 'Mild');
    await addTagValue(g, 'Hot');
    const id = (await db.rules.add(tagRule('Heat', [`${g}:1`, `${g}:2`]))) as number;
    await deleteTagValue(g, 1);
    expect(await matchOf(id)).toEqual([`${g}:2`]);
  });

  it('an ask rule honours the decision, and previewDeleteTagGroup lists it first', async () => {
    const g = await addTagGroup({ name: 'Spice level', multiple: true });
    const id = (await db.rules.add({ name: 'Needs hot', enabled: true, created_at: '', spec: { template: 'require', params: { match: { field: 'tags', op: 'has', value: `${g}:1` } } } } as never)) as number;
    expect(await previewDeleteTagGroup(g)).toEqual([{ ruleId: id, name: 'Needs hot' }]);
    const result = await deleteTagGroup(g, { [id]: 'modify' });
    expect(result.switchedOff).toEqual([{ id, name: 'Needs hot' }]);
    expect((await db.rules.get(id))!.enabled).toBe(false);
  });

  it('a value delete lists its ask rules too, and deleting with no decision deletes them', async () => {
    const g = await addTagGroup({ name: 'Spice level', multiple: true });
    await addTagValue(g, 'Mild');
    const id = (await db.rules.add({ name: 'Needs mild', enabled: true, created_at: '', spec: { template: 'require', params: { match: { field: 'tags', op: 'has', value: `${g}:1` } } } } as never)) as number;
    expect(await previewDeleteTagValue(g, 1)).toEqual([{ ruleId: id, name: 'Needs mild' }]);
    await deleteTagValue(g, 1);
    expect(await db.rules.get(id)).toBeUndefined();
  });
});
