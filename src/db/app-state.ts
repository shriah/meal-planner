import { db } from '@/db/client';

/** The one `app_state` row. */
export interface AppStateRecord {
  id: 'app';
  initialised: boolean;
  /** Guided setup: `pending` until a new library's owner answered it or turned it down; absent on one that existed before setup did. */
  setup?: 'pending' | 'done' | 'skipped';
  /** The answers last saved by guided setup: choice ids by question id. */
  setup_answers?: Record<string, string[]>;
  /** Ids of the cuisines the library was given, so none is given twice; absent on a library made before they were chosen. */
  cuisines?: string[];
}

/**
 * Whether the library has been started. "New library" is decided by this flag, never by the library
 * being empty, so anything the user deletes stays deleted. Both functions run inside a caller's transaction that
 * includes `db.app_state`.
 */
// Not `async`: an async wrapper called from inside another async function of a Dexie transaction lost the transaction
// (PrematureCommitError), so these return Dexie's own promises.
export function isInitialised(): Promise<boolean> {
  return db.app_state.get('app').then((row) => row?.initialised === true);
}

export function markInitialised(): Promise<void> {
  return db.app_state.put({ id: 'app', initialised: true }).then(() => undefined);
}
