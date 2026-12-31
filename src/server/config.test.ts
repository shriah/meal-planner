import { describe, expect, it } from 'vitest'
import { readServerConfig } from './config'

const good = {
  NODE_ENV: 'production',
  DATABASE_URL: 'libsql://planner.example.com',
  DATABASE_AUTH_TOKEN: 'token',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  BETTER_AUTH_URL: 'https://planner.example.com/',
}

describe('readServerConfig', () => {
  it('needs nothing in development', () => {
    expect(readServerConfig({ NODE_ENV: 'development' })).toMatchObject({ databaseUrl: 'file:.data/food-planner.db' })
  })

  it('names everything missing in production', () => {
    expect(() => readServerConfig({ NODE_ENV: 'production', DATABASE_URL: '' }))
      .toThrow(/DATABASE_URL is not set[\s\S]*BETTER_AUTH_SECRET is not set[\s\S]*BETTER_AUTH_URL is not set/)
  })

  it('takes complete settings, and a file without a token', () => {
    expect(readServerConfig(good)).toEqual({
      databaseUrl: good.DATABASE_URL, databaseToken: 'token', authSecret: good.BETTER_AUTH_SECRET, origin: 'https://planner.example.com',
    })
    expect(readServerConfig({ ...good, DATABASE_URL: 'file:/data/x.db', DATABASE_AUTH_TOKEN: undefined }).databaseToken).toBeUndefined()
  })

  it.each([
    ['BETTER_AUTH_URL', 'http://planner.example.com'],
    ['BETTER_AUTH_SECRET', 'too-short-value'],
    ['DATABASE_AUTH_TOKEN', ''],
    ['DATABASE_URL', 'postgres://user:hunter2@host'],
  ])('refuses a bad %s without repeating its value', (name, value) => {
    const read = () => readServerConfig({ ...good, [name]: value })
    expect(read).toThrow(name)
    if (value) expect(read).not.toThrow(value)
  })
})
