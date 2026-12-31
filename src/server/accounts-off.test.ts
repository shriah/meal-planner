// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { POST as authRoute } from '@/app/api/auth/[...all]/route'
import { GET as shareLinkRoute } from '@/app/api/share-link/route'
import { GET as syncRoute } from '@/app/api/sync/route'
import { prepareServer } from './start'

// The planner alone, on a production server that has none of the settings for accounts.
beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'production')
  for (const name of ['DATABASE_URL', 'BETTER_AUTH_SECRET', 'BETTER_AUTH_URL', 'RESEND_API_KEY', 'EMAIL_FROM']) vi.stubEnv(name, undefined)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it('starts without any settings only when accounts are switched off', async () => {
  const exit = vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('exit') })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await expect(prepareServer()).rejects.toThrow('exit')
  vi.stubEnv('NEXT_PUBLIC_ACCOUNTS', 'off')
  exit.mockClear()
  await prepareServer()
  expect(exit).not.toHaveBeenCalled()
})

it.each(['', 'Off', 'OFF', 'off ', 'false', '0', 'on'])('needs the settings when the switch says "%s"', async (value) => {
  vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('exit') })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubEnv('NEXT_PUBLIC_ACCOUNTS', value)
  await expect(prepareServer()).rejects.toThrow('exit')
})

it('has no account routes when accounts are switched off', async () => {
  vi.stubEnv('NEXT_PUBLIC_ACCOUNTS', 'off')
  const signUp = new Request('https://planner.example.com/api/auth/sign-up/email', { method: 'POST', body: '{}' })
  expect((await authRoute(signUp, { params: Promise.resolve({ all: ['sign-up', 'email'] }) })).status).toBe(404)
  expect((await syncRoute(new Request('https://planner.example.com/api/sync'))).status).toBe(404)
  expect((await shareLinkRoute(new Request('https://planner.example.com/api/share-link'))).status).toBe(404)
})
