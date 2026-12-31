import { loadEnvConfig } from '@next/env'
import { defineConfig } from 'drizzle-kit'
import { readServerConfig } from './src/server/config'

// The same env files and defaults as the app, so migrations go to the database the app reads.
loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production')
const { databaseUrl, databaseToken } = readServerConfig()

export default defineConfig({
  dialect: 'turso',
  schema: './src/server/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: databaseUrl, authToken: databaseToken },
})
