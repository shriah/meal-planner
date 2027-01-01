import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { legacyPartIds } from '@/db/parts';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import { defaultRules } from '@/rules/defaults';
import type { RuleRecord } from '@/rules';
import { getParts } from '@/services/parts-db';
import { seedIndianLibrary } from '@/test/indian-library';
import { markInitialised } from '@/db/app-state';
import { addPart, deletePart, previewDeletePart, movePart, renamePart, setPartVaried, syncStockDefaults } from '@/services/parts-edit';

const partIds = (rule: RuleRecord | undefined) => {
  const match = (rule?.spec.params as { match: { value?: number[] } }).match;
  return match.value ?? [];
};
const stored = async (key: string) => (await db.rules.toArray()).find((r) => r.default_key === key);

beforeEach(async () => {
  await Promise.all([db.rules.clear(), db.categories.clear(), db.components.clear(), db.parts.clear(), db.app_state.clear()]);
  const { parts } = await ensurePartsAndTagGroups();
  const sorted = [...parts].sort((a, b) => a.position - b.position);
  await db.rules.bulkAdd(defaultRules(sorted).map((r) => ({ ...r, enabled: true, created_at: '' })) as RuleRecord[]);
});

describe('parts service', () => {
  it('adds a part last and varied, and never-edited defaults gain it', async () => {
    const id = await addPart('  Dessert ');
    const parts = await getParts();
    expect(parts).toHaveLength(5);
    expect(parts.at(-1)).toMatchObject({ id, name: 'Dessert', varied: true, position: 4 });
    for (const key of ['variety', 'spacing', 'sides-only-when-asked']) expect(partIds(await stored(key))).toContain(id);
  });

  it('leaves an edited default alone', async () => {
    const variety = (await stored('variety'))!;
    const P = legacyPartIds(await db.parts.toArray());
    const edited = { ...variety.spec, params: { ...variety.spec.params, match: { ...(variety.spec.params as { match: object }).match, value: [P.base] } } };
    await db.rules.update(variety.id!, { spec: edited as RuleRecord['spec'] });
    await addPart('Dessert');
    expect((await stored('variety'))!.spec).toEqual(edited);
    expect(partIds(await stored('spacing'))).toHaveLength(4);
  });

  it('moving Curry first takes it out of sides-only and puts Base in', async () => {
    const P = legacyPartIds(await db.parts.toArray());
    expect(partIds(await stored('sides-only-when-asked'))).not.toContain(P.base);
    await movePart(P.curry, 0);
    expect((await getParts()).map((p) => p.position)).toEqual([0, 1, 2, 3]);
    expect((await getParts())[0].id).toBe(P.curry);
    const sides = partIds(await stored('sides-only-when-asked'));
    expect(sides).not.toContain(P.curry);
    expect(sides).toContain(P.base);
  });

  it('making Extras varied adds it to never-edited variety', async () => {
    const P = legacyPartIds(await db.parts.toArray());
    expect(partIds(await stored('variety'))).not.toContain(P.extra);
    await setPartVaried(P.extra, true);
    expect(partIds(await stored('variety'))).toContain(P.extra);
    expect(partIds(await stored('spacing'))).toContain(P.extra);
  });

  it('refuses to delete a part with dishes, and deletes an empty user part with its categories', async () => {
    const id = await addPart('Dessert');
    await db.components.add({ name: 'Kheer', part_id: id } as never);
    await expect(deletePart(id)).rejects.toThrow(/^Move or delete its 1 dish first$/);
    await db.components.add({ name: 'Halwa', part_id: id } as never);
    await expect(deletePart(id)).rejects.toThrow(/^Move or delete its 2 dishes first$/);
    await db.components.clear();
    const cat = (await db.categories.add({ name: 'Cold', part_id: id, created_at: '' } as never)) as number;
    await deletePart(id);
    expect(await db.parts.get(id)).toBeUndefined();
    expect(await db.categories.get(cat)).toBeUndefined();
    expect(partIds(await stored('variety'))).not.toContain(id);
  });

  it('deletes an empty converted Curry part with its categories, and reopening does not bring it back', async () => {
    const P = legacyPartIds(await db.parts.toArray());
    await db.components.add({ name: 'Rice', part_id: P.base, tags: {}, created_at: '' } as never);
    await db.components.add({ name: 'Dal', part_id: P.curry, tags: {}, created_at: '' } as never);
    await expect(deletePart(P.curry)).rejects.toThrow(/^Move or delete its 1 dish first$/);
    await db.components.where('part_id').equals(P.curry).delete();
    const lentil = (await db.categories.add({ name: 'lentil', part_id: P.curry, created_at: '' } as never)) as number;
    await deletePart(P.curry);
    expect(await db.parts.get(P.curry)).toBeUndefined();
    expect(await db.categories.get(lentil)).toBeUndefined();
    expect(partIds(await stored('variety'))).not.toContain(P.curry);

    // Only the first-run flag (the app sets it when it seeds) can keep the library from being new again once it is empty.
    await db.components.clear();
    for (const p of await getParts()) await deletePart(p.id);
    await db.tag_groups.clear();
    await markInitialised();
    db.close();
    await db.open();
    await seedIndianLibrary();
    await ensurePartsAndTagGroups();
    expect(await getParts()).toEqual([]);
    expect(await db.tag_groups.count()).toBe(0);
    expect(await db.components.count()).toBe(0);
  });

  it('keeps four parts and resolves legacy ids after a rename and reopen', async () => {
    const P = legacyPartIds(await db.parts.toArray());
    await renamePart(P.curry, 'Gravy');
    db.close();
    await db.open();
    await ensurePartsAndTagGroups();
    const parts = await db.parts.toArray();
    expect(parts).toHaveLength(4);
    expect(parts.find((p) => p.id === P.curry)?.name).toBe('Gravy');
    expect(legacyPartIds(parts)).toEqual(P);
  });

  it('refuses empty and duplicate names, case-insensitively', async () => {
    const P = legacyPartIds(await db.parts.toArray());
    await expect(addPart('   ')).rejects.toThrow('A part needs a name');
    await expect(addPart('curry')).rejects.toThrow('There is already a part called curry');
    await expect(renamePart(P.base, 'SUBZI')).rejects.toThrow(/already a part called/);
    await renamePart(P.base, 'BASE'); // its own name, other case
    expect(await db.parts.count()).toBe(4);
  });

  it('syncStockDefaults returns how many it rewrote', async () => {
    const before = await getParts();
    const after = before.map((p) => (p.legacy === 'extra' ? { ...p, varied: true } : p));
    expect(await syncStockDefaults(before, after)).toBe(2);
    expect(await syncStockDefaults(before, after)).toBe(0);
  });
});

describe('deleting a part cleans the rules that name it', () => {
  const add = async (rule: object) => (await db.rules.add({ enabled: true, created_at: '', ...rule } as never)) as number;

  it('rewrites an edited default over the part, after the unedited ones follow', async () => {
    const P = legacyPartIds(await db.parts.toArray());
    const variety = (await stored('variety'))!;
    const edited = { ...variety.spec, params: { ...variety.spec.params, match: { field: 'part', op: 'in', value: [P.base, P.curry] } } };
    await db.rules.update(variety.id!, { spec: edited as RuleRecord['spec'] });
    const result = await deletePart(P.curry);
    expect(partIds(await stored('variety'))).toEqual([P.base]);
    expect(partIds(await stored('spacing'))).not.toContain(P.curry);
    expect(result.changed.map((r) => r.name)).toEqual(['Vary dishes across the week']);
  });

  it('deletes the cap rule of the part and a rule of it, and the rules that name its categories', async () => {
    const P = legacyPartIds(await db.parts.toArray());
    const cap = await add({ name: 'At most one Curry per meal', spec: { template: 'limit', params: { match: { field: 'part', op: 'eq', value: P.curry }, per: 'meal', max: 1, strength: 'must' } } });
    const lentil = (await db.categories.add({ name: 'lentil', part_id: P.curry, created_at: '' } as never)) as number;
    const byCategory = await add({ name: 'No lentil', spec: { template: 'exclude', params: { match: { field: 'category', op: 'eq', value: lentil } } } });
    const result = await deletePart(P.curry);
    expect(await db.rules.get(cap)).toBeUndefined();
    expect(await db.rules.get(byCategory)).toBeUndefined();
    expect(result.removed.map((r) => r.id).sort()).toEqual([cap, byCategory].sort());
  });

  it('an ask rule honours the decision; previewDeletePart lists it', async () => {
    const P = legacyPartIds(await db.parts.toArray());
    const id = await add({ name: 'Curry only', spec: { template: 'require', params: { match: { field: 'part', op: 'eq', value: P.curry } } } });
    expect(await previewDeletePart(P.curry)).toEqual([{ ruleId: id, name: 'Curry only' }]);
    await deletePart(P.curry, { [id]: 'modify' });
    expect(await db.rules.get(id)).toMatchObject({ enabled: false });
  });

  it('a refused delete changes no rule', async () => {
    const P = legacyPartIds(await db.parts.toArray());
    await db.components.add({ name: 'Dal', part_id: P.curry, tags: {}, created_at: '' } as never);
    const before = await db.rules.toArray();
    await expect(deletePart(P.curry)).rejects.toThrow();
    expect(await db.rules.toArray()).toEqual(before);
  });

  it('a default left over no varied part survives deleting an unrelated part, and returns with varied', async () => {
    const parts = await db.parts.toArray();
    for (const p of parts) await setPartVaried(p.id, false);
    expect(partIds(await stored('variety'))).toEqual([]);
    const extra = await addPart('Dessert');
    await setPartVaried(extra, false);
    await deletePart(extra);
    expect(await stored('variety')).toBeDefined();
    expect(await stored('spacing')).toBeDefined();
    await setPartVaried(parts[0].id, true);
    expect(partIds(await stored('variety'))).toEqual([parts[0].id]);
  });

  it('deleting the last varied part deletes the unedited defaults that listed it, and only those', async () => {
    const parts = await db.parts.toArray();
    for (const p of parts.slice(1)) await setPartVaried(p.id, false);
    const result = await deletePart(parts[0].id);
    expect(await stored('variety')).toBeUndefined();
    expect(await stored('spacing')).toBeUndefined();
    expect(await stored('sides-only-when-asked')).toBeDefined();
    expect(result.removed.map((r) => r.name).sort()).toEqual(['No dish on the same or next day', 'Vary dishes across the week']);
  });

  it('deleting every part leaves no default over parts that are gone', async () => {
    for (const p of await db.parts.toArray()) await deletePart(p.id);
    expect((await db.rules.toArray()).filter((r) => ['variety', 'spacing', 'sides-only-when-asked'].includes(r.default_key ?? ''))).toEqual([]);
  });
});
