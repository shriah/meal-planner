import { addCuisines } from '@/cuisines/add-cuisines';
import { isInitialised } from '@/db/app-state';
import { db } from '@/db/client';
import { LIBRARY_TABLES, readLibrary, storeLibrary } from '@/services/library-rows';

/** Gives a new database the Indian library, as choosing Indian first in guided setup does, with the rest of setup still to answer. */
export async function seedIndianLibrary(): Promise<void> {
  await db.transaction('rw', LIBRARY_TABLES, async () => {
    if (await isInitialised()) return;
    await db.app_state.put({ id: 'app', initialised: true, setup: 'pending', cuisines: [] });
    const stored = await readLibrary();
    await storeLibrary(stored, addCuisines(stored, ['indian'], new Date().toISOString()));
  });
}
