import { describe, expect, it } from 'vitest'
import { hashPassword, verifyPassword } from './password'

describe('a stored password', () => {
  it('is scrypt at a cost OWASP recommends, with its own salt, and says how it was made', async () => {
    const [one, two] = await Promise.all([hashPassword('correct horse battery'), hashPassword('correct horse battery')])
    // https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html: N=2^16, r=8, p=2
    expect(one).toMatch(/^scrypt\$65536\$8\$2\$[0-9a-f]{32}\$[0-9a-f]{128}$/)
    expect(two).not.toBe(one)
    expect(await verifyPassword({ hash: one, password: 'correct horse battery' })).toBe(true)
    expect(await verifyPassword({ hash: one, password: 'correct horse batterz' })).toBe(false)
  })

  it('is the same however the keyboard composes an accent', async () => {
    expect(await verifyPassword({ hash: await hashPassword('caf\u00e9 caf\u00e9 caf\u00e9'), password: 'cafe\u0301 cafe\u0301 cafe\u0301' })).toBe(true)
  })

  it.each(['', 'salt:key', 'scrypt$65536$8$2$$', 'scrypt$1$8$2$aa$bb$cc'])('never matches what is not one: %s', async (hash) => {
    await expect(verifyPassword({ hash, password: '' })).rejects.toThrow('not a password hash')
  })
})
