import { mkdirSync } from 'node:fs'
import { hasAccounts } from '@/services/account-rules'
import { readServerConfig } from './config'

const LOCAL_DATABASE = '.data/accounts'

/** Checks the settings, and in development opens the database that needs none. */
export async function prepareServer(): Promise<void> {
  if (!hasAccounts()) return
  let databaseUrl: string | undefined
  try {
    ({ databaseUrl } = readServerConfig())
  } catch (error) {
    // Next would log this and go on answering every request with an error, which a host takes for a running server.
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
  // The build drops this branch, and with it the development database, from what production runs.
  if (process.env.NODE_ENV !== 'production' && !databaseUrl) {
    mkdirSync(LOCAL_DATABASE, { recursive: true })
    await (await import('./db/local')).openLocalDb(LOCAL_DATABASE)
  }
}
