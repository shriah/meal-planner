import { afterEach, describe, expect, it, vi } from 'vitest'
import { readServerConfig } from './config'

const good = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://planner:pw@db.example.com/planner?sslmode=require',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  BETTER_AUTH_URL: 'https://planner.example.com/',
  RESEND_API_KEY: 're_test',
  EMAIL_FROM: 'Food Planner <hello@example.com>',
}

afterEach(() => { vi.unstubAllEnvs() })

describe('readServerConfig', () => {
  it('needs nothing in development', () => {
    expect(readServerConfig({ NODE_ENV: 'development' }).databaseUrl).toBeUndefined()
  })

  it('names everything missing in production', () => {
    expect(() => readServerConfig({ NODE_ENV: 'production', DATABASE_URL: '' }))
      .toThrow(/DATABASE_URL is not set[\s\S]*BETTER_AUTH_SECRET is not set[\s\S]*BETTER_AUTH_URL is not set[\s\S]*RESEND_API_KEY is not set[\s\S]*EMAIL_FROM is not set/)
  })

  it('needs them in a production build, whatever NODE_ENV says when it is started', () => {
    // The build writes its own value over `process.env.NODE_ENV`.
    vi.stubEnv('NODE_ENV', 'production')
    expect(() => readServerConfig({ NODE_ENV: 'development' })).toThrow(/BETTER_AUTH_SECRET is not set/)
  })

  it('takes complete settings', () => {
    expect(readServerConfig(good)).toEqual({ databaseUrl: good.DATABASE_URL, authSecret: good.BETTER_AUTH_SECRET, origin: 'https://planner.example.com', email: { apiKey: 're_test', from: 'Food Planner <hello@example.com>' } })
    expect(readServerConfig({ ...good, DATABASE_URL: 'postgres://db/x' }).databaseUrl).toBe('postgres://db/x')
    expect(readServerConfig({ ...good, EMAIL_FROM: 'hello@example.com' }).email?.from).toBe('hello@example.com')
  })

  it.each([
    ['BETTER_AUTH_URL', 'http://planner.example.com'],
    ['BETTER_AUTH_URL', 'planner.example.com'],
    ['BETTER_AUTH_SECRET', 'too-short-value'],
    ['EMAIL_FROM', 'Somebody'],
    ['EMAIL_FROM', 'Somebody <not an address>'],
    ['DATABASE_URL', 'mysql://user:hunter2@host'],
  ])('refuses a bad %s without repeating its value', (name, value) => {
    const read = () => readServerConfig({ ...good, [name]: value })
    expect(read).toThrow(name)
    expect(read).not.toThrow(value)
  })
})
