/** Runs once before the server takes requests: a server that is not set up says so now, not when somebody signs in. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await (await import('./server/start')).prepareServer()
}
