import { db } from '@/db/client';

/** The one `app_state` row. */
export interface AppStateRecord {
  id: 'app';
  initialised: boolean;
}

/**
 * Whether the library has been given its starting data. "New library" is decided by this flag, never by the library
 * being empty, so anything the user deletes stays deleted. Both functions run inside a caller's transaction that
 * includes `db.app_state`.
 */
export async function isInitialised(): Promise<boolean> {
  return (await db.app_state.get('app'))?.initialised === true;
}

export async function markInitialised(): Promise<void> {
  await db.app_state.put({ id: 'app', initialised: true });
}
