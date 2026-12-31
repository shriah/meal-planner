// The settings the server reads from its environment. In production every one it needs must be set; development needs
// none, so accounts work after `npm run dev` with nothing to set up. `.env.example` describes them.
import { z } from 'zod'

/** Session cookies are marked secure on https only, so a server open to the world has to be reached that way. */
function isSafeAddress(text: string): boolean {
  if (!URL.canParse(text)) return false
  const { protocol, hostname } = new URL(text)
  return protocol === 'https:' || (protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1'))
}

const databaseUrl = z.string().regex(/^postgres(ql)?:\/\//, 'must start with postgres:// or postgresql://')

const production = z.object({
  DATABASE_URL: databaseUrl,
  BETTER_AUTH_SECRET: z.string().min(32, 'must be at least 32 characters; make one with `openssl rand -base64 32`'),
  BETTER_AUTH_URL: z.string().refine(isSafeAddress, 'must be the https address people open'),
})

const development = z.object({
  /** Unset, a Postgres inside this process is used, stored in `.data` (`db/local.ts`). */
  DATABASE_URL: databaseUrl.optional(),
  BETTER_AUTH_SECRET: z.string().default('for development only, never used in production'),
  /** Unset, the address of each request is used. */
  BETTER_AUTH_URL: z.url().optional(),
})

export interface ServerConfig {
  /** Always set in production, like `origin`. */
  databaseUrl?: string
  authSecret: string
  /** The address people open the app at, without a path. */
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
  const { DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL } = parsed.data
  return {
    ...(DATABASE_URL && { databaseUrl: DATABASE_URL }),
    authSecret: BETTER_AUTH_SECRET,
    ...(BETTER_AUTH_URL && { origin: new URL(BETTER_AUTH_URL).origin }),
  }
}
