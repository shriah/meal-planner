import { loadEnvConfig } from '@next/env'
import { defineConfig } from 'drizzle-kit'

// `npm run db:generate` writes a migration from the schema and needs no database. `npm run db:migrate` applies them to the
// one in DATABASE_URL; the development database applies them by itself when the server starts.
loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production')
const url = process.env.DATABASE_URL
if (process.argv.includes('migrate') && !url) throw new Error('Set DATABASE_URL to the database to migrate. See .env.example.')

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/server/db/schema.ts',
  out: './drizzle',
  ...(url && { dbCredentials: { url } }),
})
