import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

// How passwords are stored. Better Auth's own default (scrypt N=2^14, r=16, p=1) does about a quarter of the work OWASP asks
// for. This is one of the settings its Password Storage Cheat Sheet lists. It needs 64 MB for a fifth of a second, and Node
// runs at most four at once, so a function with 1 GB has room.
const NOW = { N: 2 ** 16, r: 8, p: 2 }
const KEY_BYTES = 64

type Cost = typeof NOW

const derive = (password: string, salt: string, { N, r, p }: Cost) => new Promise<Buffer>((resolve, reject) => {
  // Two keyboards can write the same accented letter differently.
  scrypt(password.normalize('NFKC'), salt, KEY_BYTES, { N, r, p, maxmem: 256 * N * r }, (error, key) => (error ? reject(error) : resolve(key)))
})

/** The cost is kept with the hash, so it can be raised later without locking anybody out. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex')
  const key = await derive(password, salt, NOW)
  return ['scrypt', NOW.N, NOW.r, NOW.p, salt, key.toString('hex')].join('$')
}

const STORED = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([0-9a-f]{32})\$([0-9a-f]{128})$/

export async function verifyPassword({ hash, password }: { hash: string; password: string }): Promise<boolean> {
  const parts = STORED.exec(hash)
  if (!parts) throw new Error('This is not a password hash.')
  const [, N, r, p, salt, key] = parts
  return timingSafeEqual(await derive(password, salt, { N: Number(N), r: Number(r), p: Number(p) }), Buffer.from(key, 'hex'))
}
