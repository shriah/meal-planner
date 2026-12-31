import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { user } from './auth-schema'

export * from './auth-schema'

// Everything stored for an account hangs on its `user` row and goes with it.
const userId = () => text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' })

/** The one copy of an account's planner (`src/services/snapshot-format.ts`). */
export const plannerSnapshot = sqliteTable('planner_snapshot', {
  userId: userId(),
  /** Counts the saves, from 1. A save names the revision it was based on. */
  revision: integer('revision').notNull(),
  /** Made up by the browser for each save, so it knows its own save again when the reply was lost. */
  saveId: text('save_id').notNull(),
  savedAt: integer('saved_at', { mode: 'timestamp_ms' }).notNull(),
  /** The snapshot as JSON text. */
  data: text('data').notNull(),
})

/** The read-only link to an account's plan. Whoever has the token can read it, so a new link means a new token. */
export const shareLink = sqliteTable('share_link', {
  userId: userId(),
  token: text('token').notNull().unique(),
  /** Decides which week is "this week" on the shared page. */
  timeZone: text('time_zone').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
})
