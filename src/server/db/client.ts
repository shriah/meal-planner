import { drizzle } from 'drizzle-orm/node-postgres'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import { Pool } from 'pg'
import { readServerConfig } from '../config'
import { logFailure } from '../log'
import * as schema from './schema'

/** Postgres, whichever driver reaches it. */
export type ServerDb = PgDatabase<PgQueryResultHKT, typeof schema>

// One database a process. Next bundles the start-up code and each route on their own, so a variable here would be several.
const held = globalThis as { foodPlannerDb?: ServerDb }

/** The server's database, reached on first use so that building the app needs no settings. */
export function serverDb(): ServerDb {
  held.foodPlannerDb ??= connect()
  return held.foodPlannerDb
}

/** Uses another database from now on: the one inside this process, in development and tests. */
export function setServerDb(db: ServerDb | undefined): void {
  held.foodPlannerDb = db
}

function connect(): ServerDb {
  const { databaseUrl } = readServerConfig()
  if (!databaseUrl) throw new Error('The development database was not opened. It is opened when the server starts.')
  // A plain Postgres connection, so any host will do. The host's pooler shares its connections between server instances:
  // every write here is one statement and `pg` keeps no named statements, which is what such poolers ask for.
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 5,
    idleTimeoutMillis: 10_000,
    // A database that went to sleep takes a few seconds to wake.
    connectionTimeoutMillis: 15_000,
  })
  // An idle connection the host closes would otherwise end the process.
  pool.on('error', (error) => logFailure('A database connection was lost', error))
  return drizzle(pool, { schema })
}
