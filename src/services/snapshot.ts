import Dexie from 'dexie';
import { z } from 'zod';
import { db } from '@/db/client';
import { ROW_SCHEMAS } from '@/db/row-schemas';
import type { VersionedDexie } from '@/db/versioned-dexie';

// A snapshot is everything the app stores, as one plain JSON value: every table of the Dexie schema with its rows, read at
// one moment. It knows nothing of files or the interface, so a backup file and a server can hold the same thing. Only
// IndexedDB is read: `localStorage` (the Gemini key) is never in it.

const FORMAT = 'food-planner-snapshot';
/** The shape of the envelope below. Raise it only when that shape changes; table changes raise the database version. */
const FORMAT_VERSION = 1;
/** A library with ten years of plans is under 5 MB. */
export const MAX_SNAPSHOT_BYTES = 20 * 1024 * 1024;

const RowSchema = z.record(z.string(), z.unknown());
const HeaderSchema = z.looseObject({ format: z.literal(FORMAT), formatVersion: z.int().positive() });
const SnapshotSchema = z.strictObject({
  format: z.literal(FORMAT),
  formatVersion: z.literal(FORMAT_VERSION),
  /** The Dexie version the rows are stored at. */
  databaseVersion: z.int().positive(),
  createdAt: z.iso.datetime(),
  /** Table name to its rows, each holding its own primary key. */
  tables: z.record(z.string(), z.array(RowSchema)),
});
export type Snapshot = z.infer<typeof SnapshotSchema>;
type Tables = Snapshot['tables'];

const MESSAGES = {
  'not-a-snapshot': 'This is not a Food Planner backup.',
  damaged: 'This backup is damaged and cannot be used.',
  newer: 'This backup was made by a newer version of the app. Reload the app and try again.',
  'too-large': 'This file is too large to be a Food Planner backup.',
  'app-outdated': 'The app was updated since this page was opened. Reload the page and try again.',
  'no-room': 'There is not enough storage space in this browser.',
} as const;

/** Why a snapshot was refused; the message is written for the person using the app. */
export class SnapshotError extends Error {
  constructor(readonly reason: keyof typeof MESSAGES, options?: ErrorOptions) {
    super(MESSAGES[reason], options);
    this.name = 'SnapshotError';
  }
}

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

/** The snapshot in a text, checked as far as its text goes. `checkSnapshot` checks what it holds. */
export function parseSnapshot(text: string): Snapshot {
  if (text.length > MAX_SNAPSHOT_BYTES) throw new SnapshotError('too-large');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    throw new SnapshotError(text.includes(`"${FORMAT}"`) ? 'damaged' : 'not-a-snapshot', { cause });
  }
  return checkEnvelope(value);
}

function checkEnvelope(value: unknown): Snapshot {
  const header = HeaderSchema.safeParse(value);
  if (!header.success) throw new SnapshotError('not-a-snapshot', { cause: header.error });
  if (header.data.formatVersion > FORMAT_VERSION) throw new SnapshotError('newer');
  const snapshot = SnapshotSchema.safeParse(value);
  if (!snapshot.success) throw new SnapshotError('damaged', { cause: snapshot.error });
  return snapshot.data;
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
 * checked first, so any value may be passed. Open tabs still hold the old data: see `announceRestored`.
 */
export async function restoreSnapshot(value: unknown, into: VersionedDexie = db): Promise<void> {
  await openCurrent(into);
  const { tables } = await checkSnapshot(value, into);
  try {
    await writeTables(into, tables);
  } catch (error) {
    throw isOutOfRoom(error) ? new SnapshotError('no-room', { cause: error }) : error;
  }
}

/** What a snapshot holds, in the words of the app. A dish's own rules are not counted, as the Rules page does not list them. */
export function summariseSnapshot({ tables }: Snapshot): { dishes: number; rules: number; weeks: number } {
  return {
    dishes: tables.components?.length ?? 0,
    rules: tables.rules?.filter((r) => r.owner_component_id === undefined).length ?? 0,
    weeks: tables.saved_plans?.length ?? 0,
  };
}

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
