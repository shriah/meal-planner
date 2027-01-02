'use client'

import Link from 'next/link'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, RULE_CLEANUP_NOTICE_ID, type RuleCleanupEntry } from '@/db/client'
import { Notice } from '@/components/patterns/Notice'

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
    <Notice
      variant="info"
      title="Rules were updated after a delete"
      dismiss={{ label: 'Dismiss rule cleanup notice', onDismiss: () => void db.notices.update(RULE_CLEANUP_NOTICE_ID, { dismissed: true }) }}
    >
      <details>
        <summary className="cursor-pointer">{cleanupSummary(entries)}</summary>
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
    </Notice>
  )
}
