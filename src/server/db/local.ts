import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { setServerDb } from './client'
import * as schema from './schema'

/**
 * Opens a Postgres that runs inside this process and brings it up to date, with the same tables and migrations as
 * production. For development (a folder) and tests (`memory://`); a folder must not be open in two processes at once.
 * Returns the clean-up.
 */
export async function openLocalDb(place: string): Promise<() => Promise<void>> {
  const client = await PGlite.create(place)
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder: 'drizzle' })
  setServerDb(db)
  return async () => {
    setServerDb(undefined)
    await client.close()
  }
}
