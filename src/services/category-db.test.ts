import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { legacyPartIds } from '@/db/parts';
import { ensurePartsAndTagGroups } from '@/db/parts-store';
import { addCategory, getCategoriesByPart } from '@/services/category-db';
import type { PartRecord } from '@/types/part';

beforeEach(async () => {
  await db.categories.clear();
  await ensurePartsAndTagGroups();
});

describe('addCategory', () => {
  it('gives a category of a converted part the kind of its part', async () => {
    const P = legacyPartIds(await db.parts.toArray());
    const base = await db.categories.get(await addCategory({ part_id: P.base, name: 'millet' }));
    const extra = await db.categories.get(await addCategory({ part_id: P.extra, name: 'pickle' }));
    const curry = await db.categories.get(await addCategory({ part_id: P.curry, name: 'lentil' }));
    expect([base?.kind, base?.part_id]).toEqual(['base', P.base]);
    expect([extra?.kind, extra?.part_id]).toEqual(['extra', P.extra]);
    expect([curry?.kind, curry?.part_id]).toEqual(['curry', P.curry]);
  });

  it('stores no kind on a category of a part with no legacy', async () => {
    const dessert = (await db.parts.add({ name: 'Dessert', position: 4, varied: false, created_at: '' } as PartRecord)) as number;
    const stored = await db.categories.get(await addCategory({ part_id: dessert, name: 'Cold' }));
    expect(stored?.part_id).toBe(dessert);
    expect(stored && 'kind' in stored).toBe(false);
  });
});

describe('getCategoriesByPart', () => {
  it('lists the categories of one part by name', async () => {
    const P = legacyPartIds(await db.parts.toArray());
    await addCategory({ part_id: P.base, name: 'Wheat' });
    await addCategory({ part_id: P.base, name: 'Millet' });
    await addCategory({ part_id: P.extra, name: 'Pickle' });
    expect((await getCategoriesByPart(P.base)).map((c) => c.name)).toEqual(['Millet', 'Wheat']);
    expect((await getCategoriesByPart(P.extra)).map((c) => c.name)).toEqual(['Pickle']);
    expect(await getCategoriesByPart(9999)).toEqual([]);
  });
});
