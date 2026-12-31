import type { Snapshot } from './snapshot-format'

export type Tables = Snapshot['tables']

/** A short text that is the same for the same rows. Browsers offer the hash only on https pages and localhost. */
export async function fingerprint(tables: Tables): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(tables)))
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
