// The settings the server reads from its environment. In production every one it needs must be set; development has
// defaults, so accounts work after `npm run dev` with nothing to set up. `.env.example` describes them.
import { z } from 'zod'

const localHost = (url: URL) => url.hostname === 'localhost' || url.hostname === '127.0.0.1'

const production = z.object({
  DATABASE_URL: z.string().regex(/^(libsql|https|file):/, 'must start with libsql:, https: or file:'),
  DATABASE_AUTH_TOKEN: z.string().min(1).optional(),
  BETTER_AUTH_SECRET: z.string().min(32, 'must be at least 32 characters; make one with `openssl rand -base64 32`'),
  BETTER_AUTH_URL: z.url().refine((text) => {
    const url = new URL(text)
    return url.protocol === 'https:' || localHost(url)
  }, 'must be the https address people open'),
}).refine((env) => env.DATABASE_URL.startsWith('file:') || env.DATABASE_AUTH_TOKEN, {
  path: ['DATABASE_AUTH_TOKEN'],
  error: 'is needed for a hosted database',
})

const development = z.object({
  DATABASE_URL: z.string().default('file:.data/food-planner.db'),
  DATABASE_AUTH_TOKEN: z.string().optional(),
  BETTER_AUTH_SECRET: z.string().default('for development only, never used in production'),
  /** Unset, the address of each request is used. */
  BETTER_AUTH_URL: z.url().optional(),
})

export interface ServerConfig {
  databaseUrl: string
  databaseToken?: string
  authSecret: string
  /** The address people open the app at, without a path. Always set in production. */
  origin?: string
}

/** Reads the settings; the error lists every one that is missing or wrong, by name and never by value. */
export function readServerConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  // An empty line in an env file means "not set".
  const set = Object.fromEntries(Object.entries(env).filter(([, value]) => value))
  const parsed = (env.NODE_ENV === 'production' ? production : development).safeParse(set)
  if (!parsed.success) {
    const problems = parsed.error.issues.map(({ path, code, message }) => `  ${path.join('.')} ${code === 'invalid_type' ? 'is not set' : message}`)
    throw new Error(`The server's settings are not complete. See .env.example.\n${problems.join('\n')}`)
  }
  const { DATABASE_URL, DATABASE_AUTH_TOKEN, BETTER_AUTH_SECRET, BETTER_AUTH_URL } = parsed.data
  return {
    databaseUrl: DATABASE_URL,
    ...(DATABASE_AUTH_TOKEN && { databaseToken: DATABASE_AUTH_TOKEN }),
    authSecret: BETTER_AUTH_SECRET,
    ...(BETTER_AUTH_URL && { origin: new URL(BETTER_AUTH_URL).origin }),
  }
}
