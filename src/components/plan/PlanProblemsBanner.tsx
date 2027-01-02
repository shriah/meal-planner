'use client'

import Link from 'next/link'
import { SAFETY_CAP_MS } from '@/planner'
import { usePlanStore } from '@/stores/plan-store'
import { Notice } from '@/components/patterns/Notice'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Explains what the last generated plan could not do: broken rules and rules that were skipped. */
export function PlanProblemsBanner() {
  const problems = usePlanStore(s => s.problems)
  const ruleIssues = usePlanStore(s => s.ruleIssues)
  const stoppedEarly = usePlanStore(s => s.stoppedEarly)
  const dismissed = usePlanStore(s => s.problemsDismissed)
  const dismiss = usePlanStore(s => s.dismissProblems)

  const broken = problems.filter(p => p.level === 'hard')
  if (dismissed || (broken.length === 0 && ruleIssues.length === 0 && !stoppedEarly)) return null

  const summary = [
    broken.length > 0 && `${plural(broken.length, 'rule could not be met', 'rules could not be met')} — see highlighted meals`,
    ruleIssues.length > 0 && `${plural(ruleIssues.length, 'rule was skipped', 'rules were skipped')}`,
  ].filter(Boolean).join('; ')
  const note = `Planning took too long on this device, so this is the best week found in ${SAFETY_CAP_MS / 1000} seconds. Regenerate to try again.`

  return (
    <Notice variant="warning" dismiss={{ label: summary ? 'Dismiss plan problems' : 'Dismiss notice', onDismiss: dismiss }}>
      {stoppedEarly && <p>{note}</p>}
      {summary && (
        <details>
          <summary className="cursor-pointer">{summary}</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {broken.map((p, i) => (
              <li key={`p${i}`}>
                {p.message}
                {p.ruleId !== undefined && (
                  <>{' '}<Link href={`/rules#rule-${p.ruleId}`} className="underline">Open rule</Link></>
                )}
              </li>
            ))}
            {ruleIssues.map((issue) => <li key={`r${issue.ruleId}`}>Skipped “{issue.name}”: {issue.message}</li>)}
          </ul>
        </details>
      )}
    </Notice>
  )
}
