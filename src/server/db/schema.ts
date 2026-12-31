import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { user } from './auth-schema'

export * from './auth-schema'

// Everything stored for an account hangs on its `user` row and goes with it.
const userId = () => text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' })

/** The one copy of an account's planner (`src/services/snapshot-format.ts`). */
export const plannerSnapshot = pgTable('planner_snapshot', {
  userId: userId(),
  /** Counts the saves, from 1. A save names the revision it was based on. */
  revision: integer('revision').notNull(),
  /** Made up by the browser for each save, so it knows its own save again when the reply was lost. */
  saveId: text('save_id').notNull(),
  savedAt: timestamp('saved_at', { withTimezone: true }).notNull(),
  /** The snapshot as JSON text. Not `jsonb`, which reorders keys: the browser compares copies by their text. */
  data: text('data').notNull(),
})

/** The read-only link to an account's plan. Whoever has the token can read it, so a new link means a new token. */
export const shareLink = pgTable('share_link', {
  userId: userId(),
  token: text('token').notNull().unique(),
  /** Decides which week is "this week" on the shared page. */
  timeZone: text('time_zone').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
})

/** How many emails were asked for, per address and in total (`email-limits.ts`). Not tied to an account: there may be none. */
export const emailCount = pgTable('email_count', {
  /** The address is in it only as a keyed hash. */
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
})
