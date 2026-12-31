import { z } from 'zod';

// A snapshot is everything the app stores, as one plain JSON value: every table of the Dexie schema with its rows, read at
// one moment. It knows nothing of files or the interface, so a backup file and a server hold the same thing. The server uses
// this file too, so it must not import the browser's database. Only IndexedDB is read: `localStorage` (the Gemini key) is
// never in it.

export const FORMAT = 'food-planner-snapshot';
/** The shape of the envelope below. Raise it only when that shape changes; table changes raise the database version. */
export const FORMAT_VERSION = 1;
/** A library with ten years of plans is under 5 MB. */
export const MAX_SNAPSHOT_BYTES = 20 * 1024 * 1024;

export const RowSchema = z.record(z.string(), z.unknown());
const HeaderSchema = z.looseObject({ format: z.literal(FORMAT), formatVersion: z.int().positive() });
export const SnapshotSchema = z.strictObject({
  format: z.literal(FORMAT),
  formatVersion: z.literal(FORMAT_VERSION),
  /** The Dexie version the rows are stored at. */
  databaseVersion: z.int().positive(),
  createdAt: z.iso.datetime(),
  /** Table name to its rows, each holding its own primary key. */
  tables: z.record(z.string(), z.array(RowSchema)),
});
export type Snapshot = z.infer<typeof SnapshotSchema>;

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

export function checkEnvelope(value: unknown): Snapshot {
  const header = HeaderSchema.safeParse(value);
  if (!header.success) throw new SnapshotError('not-a-snapshot', { cause: header.error });
  if (header.data.formatVersion > FORMAT_VERSION) throw new SnapshotError('newer');
  const snapshot = SnapshotSchema.safeParse(value);
  if (!snapshot.success) throw new SnapshotError('damaged', { cause: snapshot.error });
  return snapshot.data;
}

/** What a snapshot holds, in the words of the app. A dish's own rules are not counted, as the Rules page does not list them. */
export function summariseSnapshot({ tables }: Snapshot): { dishes: number; rules: number; weeks: number } {
  return {
    dishes: tables.components?.length ?? 0,
    rules: tables.rules?.filter((r) => r.owner_component_id === undefined).length ?? 0,
    weeks: tables.saved_plans?.length ?? 0,
  };
}
