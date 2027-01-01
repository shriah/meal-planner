import { db } from '@/db/client';
import { isInitialised, markInitialised } from '@/db/app-state';

/**
 * Marks a database nobody used yet as a new library waiting for guided setup, which gives it its parts and dishes once
 * the person said what they cook (`services/setup-db.ts`). One that already holds parts or dishes is only marked as
 * started. Does nothing the second time, so a library emptied on purpose stays empty.
 */
export function startLibrary(): Promise<void> {
  return db.transaction('rw', db.app_state, db.parts, db.components, async () => {
    if (await isInitialised()) return;
    if ((await db.parts.count()) + (await db.components.count()) > 0) await markInitialised();
    else await db.app_state.put({ id: 'app', initialised: true, setup: 'pending', cuisines: [] });
  });
}
