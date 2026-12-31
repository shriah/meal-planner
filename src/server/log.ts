/**
 * Logs a failure by what was being done, the kind of error and where it happened. Never its message: a database error
 * quotes the query's values, which are people's plans and addresses, and a drawing error quotes the text it drew.
 */
export function logFailure(what: string, error: unknown): void {
  const where = error instanceof Error ? error.stack?.split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 5).join('\n') : undefined
  // A database's code ("23505", "ECONNREFUSED") says what went wrong and holds no values.
  const cause = error instanceof Error ? error.cause : undefined
  const code = [error, cause].map((e) => (e && typeof e === 'object' && 'code' in e && typeof e.code === 'string' ? e.code : '')).find((c) => /^[A-Z0-9_]{1,60}$/.test(c))
  console.error(`${what}:`, error instanceof Error ? error.name : typeof error, code ?? '', where)
}
