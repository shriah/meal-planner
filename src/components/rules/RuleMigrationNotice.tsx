'use client'

import { useLiveQuery } from 'dexie-react-hooks'
import { X } from 'lucide-react'
import { db, RULE_MIGRATION_NOTICE_ID, RULE_MIGRATION_NOTICE_V27_ID, type NoticeRecord } from '@/db/client'

/**
 * Shown once after an upgrade that could not carry every rule over: the old rules v14 removed, and the rules v27 left
 * on the old tag fields, which dishes no longer have, so they match nothing and are skipped when planning.
 */
export function RuleMigrationNotice() {
  const notices = useLiveQuery(() => db.notices.bulkGet([RULE_MIGRATION_NOTICE_ID, RULE_MIGRATION_NOTICE_V27_ID]))
  const [removed, leftOnOldFields] = notices ?? []
  return (
    <>
      <Notice
        notice={removed}
        title="Rules were upgraded to the new planner"
        text={(n) => `${n.converted} rules were converted. These old rules could not be converted faithfully and were removed:`}
        dismissLabel="Dismiss rule upgrade notice"
      />
      <Notice
        notice={leftOnOldFields}
        title="Some rules still match on old dish fields"
        text={() => 'These rules match on dietary, protein, region or occasion values that could not be turned into tags. Dishes no longer have these fields, so these rules match nothing and are not planned. Edit each to match a tag instead, or delete it:'}
        dismissLabel="Dismiss old dish fields notice"
      />
    </>
  )
}

function Notice({ notice, title, text, dismissLabel }: {
  notice: NoticeRecord | undefined
  title: string
  text: (notice: NoticeRecord) => string
  dismissLabel: string
}) {
  if (!notice || notice.dismissed || notice.dropped.length === 0) return null
  const dismiss = () => db.notices.update(notice.id, { dismissed: true })

  return (
    <div role="status" className="mb-4 flex items-start gap-3 rounded-md border border-border bg-muted/40 px-4 py-3 text-sm">
      <div className="flex-1 space-y-2">
        <p className="font-medium">{title}</p>
        <p className="text-muted-foreground">{text(notice)}</p>
        <ul className="list-disc space-y-1 pl-5">
          {notice.dropped.map((rule) => (
            <li key={rule.id}><span className="font-medium">{rule.name}</span> — {rule.reason}</li>
          ))}
        </ul>
      </div>
      <button onClick={dismiss} className="shrink-0 p-1 hover:bg-muted rounded" aria-label={dismissLabel}>
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
