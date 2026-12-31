import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createClient } from '@libsql/client'
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { readServerConfig } from '../config'
import * as schema from './schema'

export type ServerDb = LibSQLDatabase<typeof schema>

let opened: ServerDb | undefined

/** The server's database, opened on first use so that building the app needs no settings. */
export function serverDb(): ServerDb {
  if (!opened) {
    const { databaseUrl, databaseToken } = readServerConfig()
    if (databaseUrl.startsWith('file:')) mkdirSync(dirname(databaseUrl.slice('file:'.length)), { recursive: true })
    opened = drizzle(createClient({ url: databaseUrl, authToken: databaseToken }), { schema })
  }
  return opened
}

/** Brings the database's tables up to date. Development and tests only: in production it is `npm run db:migrate`. */
export function migrateServerDb(): Promise<void> {
  return migrate(serverDb(), { migrationsFolder: 'drizzle' })
}
