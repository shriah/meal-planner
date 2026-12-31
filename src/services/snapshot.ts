import Dexie from 'dexie';
import { z } from 'zod';
import { db } from '@/db/client';
import { ROW_SCHEMAS } from '@/db/row-schemas';
import type { VersionedDexie } from '@/db/versioned-dexie';
import { checkEnvelope, FORMAT, FORMAT_VERSION, RowSchema, SnapshotError, type Snapshot } from './snapshot-format';

// Taking and restoring a snapshot in this browser's database. What a snapshot is: `snapshot-format.ts`.

export { MAX_SNAPSHOT_BYTES, parseSnapshot, SnapshotError, summariseSnapshot, type Snapshot } from './snapshot-format';

type Tables = Snapshot['tables'];

/** Reads every table in one transaction. */
export async function takeSnapshot(from: VersionedDexie = db): Promise<Snapshot> {
  await openCurrent(from);
  return {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    databaseVersion: from.latestVersion,
    createdAt: new Date().toISOString(),
    tables: await readTables(from),
  };
}

/**
 * Checks a snapshot from outside and returns it as it would be stored today. The rows are loaded into a temporary
 * database at the snapshot's own version, which is then opened at today's, so Dexie runs the upgrades real databases get.
 * Nothing stored is read or changed.
 */
export async function checkSnapshot(value: unknown, target: VersionedDexie = db): Promise<Snapshot> {
  const snapshot = checkEnvelope(value);
  if (snapshot.databaseVersion > target.latestVersion) throw new SnapshotError('newer');

  // One fixed name: a copy left by a closed tab is cleared by the next check.
  const name = `${target.name}-restore`;
  const old = target.copyAs(name, snapshot.databaseVersion);
  const today = target.copyAs(name);
  try {
    if (!sameNames(Object.keys(snapshot.tables), tableNames(old))) throw new SnapshotError('damaged');
    if (old.tables.some((t) => snapshot.tables[t.name].some((row) => !hasKey(row, t.schema.primKey.keyPath)))) throw new SnapshotError('damaged');
    await Dexie.delete(name);
    await writeTables(old, snapshot.tables);
    old.close();
    const tables = await readTables(today);
    for (const [table, rows] of Object.entries(tables)) {
      const checked = z.array(ROW_SCHEMAS[table] ?? RowSchema).safeParse(rows);
      if (!checked.success) throw new SnapshotError('damaged', { cause: checked.error });
    }
    return { ...snapshot, databaseVersion: target.latestVersion, tables };
  } catch (error) {
    throw error instanceof SnapshotError ? error : new SnapshotError(isOutOfRoom(error) ? 'no-room' : 'damaged', { cause: error });
  } finally {
    old.close();
    today.close();
    await Dexie.delete(name);
  }
}

/**
 * Replaces everything stored with a snapshot, in one transaction: it fully succeeds or changes nothing. The snapshot is
 * checked first, so any value may be passed. With `replacing`, nothing is changed unless those are still the rows stored,
 * and the answer is false when they are not. Open tabs still hold the old data: see `announceRestored`.
 */
export async function restoreSnapshot(value: unknown, into: VersionedDexie = db, replacing?: Tables): Promise<boolean> {
  await openCurrent(into);
  const { tables } = await checkSnapshot(value, into);
  try {
    return await into.transaction('rw', into.tables, async () => {
      if (replacing && !sameTables(await readTables(into), replacing)) return false;
      await writeTables(into, tables);
      return true;
    });
  } catch (error) {
    throw isOutOfRoom(error) ? new SnapshotError('no-room', { cause: error }) : error;
  }
}

/** Whether two sets of tables hold the same rows. */
export const sameTables = (a: Tables, b: Tables): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Opens the database, refusing one that a newer version of the app has already upgraded: this code does not know its tables. */
async function openCurrent(database: VersionedDexie): Promise<void> {
  if (!database.isOpen()) await database.open();
  if (Math.floor(database.verno) > database.latestVersion) throw new SnapshotError('app-outdated');
}

const tableNames = (database: Dexie) => database.tables.map((t) => t.name);

function sameNames(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((name) => b.includes(name));
}

/** Without this a row that lost its id would silently be given a new one. */
function hasKey(row: Tables[string][number], keyPath: string | string[] | null | undefined): boolean {
  return [keyPath ?? []].flat().every((path) => row[path] !== undefined);
}

function readTables(database: Dexie): Promise<Tables> {
  return database.transaction('r', database.tables, async () => {
    const tables: Tables = {};
    for (const table of database.tables) tables[table.name] = await table.toArray();
    return tables;
  });
}

function writeTables(database: Dexie, tables: Tables): Promise<void> {
  return database.transaction('rw', database.tables, async () => {
    for (const table of database.tables) {
      await table.clear();
      await table.bulkAdd(tables[table.name]);
    }
  });
}

function isOutOfRoom(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === Dexie.errnames.QuotaExceeded || ('inner' in error && isOutOfRoom(error.inner));
}
