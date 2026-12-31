import { readServerConfig } from './config'
import { migrateServerDb } from './db/client'

export async function prepareServer(): Promise<void> {
  try {
    readServerConfig()
  } catch (error) {
    // Next would log this and go on answering every request with an error, which a host takes for a running server.
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
  if (process.env.NODE_ENV !== 'production') await migrateServerDb()
}
