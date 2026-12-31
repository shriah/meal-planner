'use client'

import Link from 'next/link'
import { useLiveQuery } from 'dexie-react-hooks'
import { X } from 'lucide-react'
import { db, RULE_CLEANUP_NOTICE_ID, type RuleCleanupEntry } from '@/db/client'

/** "2 rules changed, 1 removed, 1 switched off": the parts that are zero are left out. */
export function cleanupSummary(entries: readonly RuleCleanupEntry[]): string {
  const count = (reason: RuleCleanupEntry['reason']) => entries.filter((e) => e.reason === reason).length
  const parts = [
    { n: count('rewritten'), what: 'changed' },
    { n: count('removed'), what: 'removed' },
    { n: count('switched off'), what: 'switched off' },
  ].filter((p) => p.n > 0)
  return parts.map((p, i) => (i === 0 ? `${p.n} ${p.n === 1 ? 'rule' : 'rules'} ${p.what}` : `${p.n} ${p.what}`)).join(', ')
}

const REASON_TEXT: Record<RuleCleanupEntry['reason'], string> = {
  rewritten: 'no longer names what was deleted',
  removed: 'removed, nothing was left for it to apply to',
  'switched off': 'kept switched off, edit it to use it again',
}

/** What deletes did to rules since it was last dismissed. Renders nothing when there is nothing to say. */
export function RuleCleanupNotice() {
  const notice = useLiveQuery(() => db.notices.get(RULE_CLEANUP_NOTICE_ID))
  const entries = notice?.changed ?? []
  if (!notice || notice.dismissed || entries.length === 0) return null
  // A rule the notice says was removed is gone, whatever else was said of it earlier.
  const gone = new Set(entries.filter((e) => e.reason === 'removed').map((e) => e.id))

  return (
    <div role="status" className="mb-4 flex items-start gap-3 rounded-md border border-border bg-muted/40 px-4 py-3 text-sm">
      <div className="flex-1 space-y-1">
        <p className="font-medium">Rules were updated after a delete</p>
        <details>
          <summary className="cursor-pointer text-muted-foreground">{cleanupSummary(entries)}</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {entries.map((entry, i) => (
              <li key={`${entry.id}-${i}`}>
                {gone.has(entry.id)
                  ? <span className="font-medium">{entry.name}</span>
                  : <Link href={`/rules#rule-${entry.id}`} className="font-medium underline">{entry.name}</Link>}
                {' '}— {REASON_TEXT[entry.reason]}
              </li>
            ))}
          </ul>
        </details>
      </div>
      <button
        onClick={() => void db.notices.update(RULE_CLEANUP_NOTICE_ID, { dismissed: true })}
        className="shrink-0 rounded p-1 hover:bg-muted"
        aria-label="Dismiss rule cleanup notice"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
