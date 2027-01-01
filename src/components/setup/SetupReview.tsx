'use client'

import Link from 'next/link'
import { cuisinesOf } from '@/cuisines'
import type { SetupChanges } from '@/services/setup-db'
import type { SetupRule } from '@/setup/rules'
import { useSetupTrial } from './useSetup'

interface SetupReviewProps {
  /** Every rule the answers ask for. */
  wanted: readonly SetupRule[]
  changes: SetupChanges
  skipped: ReadonlySet<string>
  /** The rules of the steps that were answered, less those the person keeps their own version of. */
  shown: readonly SetupRule[]
  /** The cuisines chosen just now, whose dishes are stored with the answers. */
  cuisines: readonly string[]
  /** The library holds no dish, so there is nothing to plan or to make rules about. */
  isEmpty: boolean
}

const Names = ({ names }: { names: readonly string[] }) => (
  <ul className="list-disc space-y-1 pl-5 text-sm">{names.map((n) => <li key={n}>{n}</li>)}</ul>
)

/** What saving will do, in words, with a trial week that shows whether the dishes allow it. */
export function SetupReview(props: SetupReviewProps) {
  if (props.isEmpty) return <p className="text-sm">Your library starts empty. Add your own dishes to it, and then plan a week. You can come back to this setup from the Rules page.</p>
  return <Outcome {...props} />
}

function Outcome({ wanted, changes, skipped, shown, cuisines }: SetupReviewProps) {
  const trial = useSetupTrial(wanted, skipped, cuisines)
  const dropped = changes.remove.filter((r) => !wanted.some((w) => w.setup_key === r.setup_key))
  return (
    <div className="space-y-6">
      {cuisines.length > 0 && <p className="text-sm">You get the dishes of: {cuisinesOf(cuisines).map((c) => c.label).join(', ')}.</p>}
      {shown.length > 0 ? <Names names={shown.map((r) => r.name)} /> : <p className="text-sm">Nothing new: any dish may be planned on any day.</p>}
      {dropped.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">No longer needed, so removed</h2>
          <Names names={dropped.map((r) => r.name)} />
        </section>
      )}
      {changes.kept.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">You changed these yourself, so they stay as they are</h2>
          <Names names={changes.kept.map((r) => (r.enabled ? r.name : `${r.name} (switched off)`))} />
          <p className="text-sm text-muted-foreground">To use your new answer instead, delete the rule on the <Link href="/rules" className="underline">Rules page</Link> first.</p>
        </section>
      )}
      <div role="status" className="text-sm">
        {trial === undefined && <p className="text-muted-foreground">Trying it with your dishes…</p>}
        {trial === 'failed' && <p className="text-muted-foreground">A trial week could not be planned. You can still save.</p>}
        {trial !== undefined && trial !== 'failed' && trial.broken.length === 0 && <p className="text-muted-foreground">We tried a week with your dishes, and all of this fits.</p>}
        {trial !== undefined && trial !== 'failed' && trial.broken.length > 0 && (
          <div className="space-y-2 rounded-md border-2 border-amber-400 bg-amber-50 p-3 dark:bg-amber-950/20">
            <p>We tried a week with your dishes, and could not keep everything. This had to give way to the rest:</p>
            <ul className="list-disc space-y-1 pl-5">
              {trial.broken.map((b) => (
                <li key={b.ruleId ?? b.name}>{b.ruleId === undefined ? b.name : <Link href={`/rules#rule-${b.ruleId}`} className="underline">{b.name}</Link>}</li>
              ))}
            </ul>
            <p>Go back to change an answer, or save it as it is.</p>
          </div>
        )}
      </div>
      <p className="text-sm text-muted-foreground">These are saved as rules. You can change or delete them on the Rules page.</p>
    </div>
  )
}
