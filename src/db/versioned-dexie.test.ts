import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { VersionedDexie } from './versioned-dexie';

function people(): VersionedDexie {
  const db = new VersionedDexie('people');
  db.version(1).stores({ people: '++id', scratch: 'id' });
  db.version(2).stores({ people: '++id, name', scratch: null }).upgrade((tx) => tx.table('people').toCollection().modify((p) => { p.name = p.name.toUpperCase(); }));
  db.version(3).stores({ pets: '++id' });
  return db;
}

describe('VersionedDexie', () => {
  afterEach(() => Dexie.delete('copy'));

  it('declares its versions on a copy, up to the version asked for', () => {
    expect(people().latestVersion).toBe(3);
    expect(people().copyAs('copy').tables.map((t) => t.name).sort()).toEqual(['people', 'pets']);
    expect(people().copyAs('copy', 1).tables.map((t) => t.name).sort()).toEqual(['people', 'scratch']);
  });

  it('runs the same upgrades on a copy opened first at an older version', async () => {
    const old = people().copyAs('copy', 1);
    await old.table('people').add({ name: 'asha' });
    old.close();

    const today = people().copyAs('copy');
    expect(await today.table('people').toArray()).toEqual([{ id: 1, name: 'ASHA' }]);
    expect(today.backendDB().objectStoreNames.contains('scratch')).toBe(false);
    today.close();
  });
});
