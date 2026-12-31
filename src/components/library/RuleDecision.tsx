'use client'

import { useEffect, useRef, useState } from 'react'
import type { CleanupDecision } from '@/services/rule-cleanup'

/** A rule a delete would stop to ask about. */
export interface AskedRule { ruleId: number; name: string }
/** What to do with each asked rule, by rule id; a rule with no choice is deleted. */
export type Decisions = Record<number, CleanupDecision>

/** The rules a delete would ask about: undefined until read; `error` when they could not be read. */
export interface AskedState { rules: AskedRule[] | undefined; error: string | undefined }

/**
 * The rules `load` says a delete would ask about, read when `deps` change (nothing is read while `load` is null).
 * A delete must wait for `rules` to be defined, and a failed read is an `error`, never "nothing to ask".
 */
export function useAskedRules(load: (() => Promise<AskedRule[]>) | null, deps: readonly unknown[]): AskedState {
  const key = load ? JSON.stringify(deps) : null
  const [state, setState] = useState<{ key: string | null; rules?: AskedRule[]; error?: string }>({ key: null })
  const latest = useRef(load)
  useEffect(() => { latest.current = load })
  useEffect(() => {
    if (key === null) return
    let stale = false
    latest.current!().then(
      (rules) => { if (!stale) setState({ key, rules }) },
      () => { if (!stale) setState({ key, error: 'Could not check which rules this affects. Close this and try again.' }) },
    )
    return () => { stale = true }
  }, [key])
  return state.key === key ? { rules: state.rules, error: state.error } : { rules: undefined, error: undefined }
}

/** The choices made for one delete (`target`); choosing for another target starts afresh, so none carry over. */
export function useDecisions<T>(target: T | null): [Decisions, (ruleId: number, decision: CleanupDecision) => void] {
  const [state, setState] = useState<{ target: T | null; value: Decisions }>({ target: null, value: {} })
  const decisions = state.target === target ? state.value : {}
  return [decisions, (ruleId, decision) => setState({ target, value: { ...decisions, [ruleId]: decision } })]
}

/** For each rule that would be left unable to work: delete it (the default), or keep it switched off with the reference removed. */
export function RuleDecisions({ rules, decisions, onChange }: {
  rules: readonly AskedRule[] | undefined
  decisions: Decisions
  onChange: (ruleId: number, decision: CleanupDecision) => void
}) {
  if (!rules || rules.length === 0) return null
  return (
    <fieldset className="space-y-2 rounded-md border border-border px-3 py-2 text-xs">
      <legend className="px-1 font-medium">These rules cannot work without it. Choose what happens to each:</legend>
      {rules.map((rule) => {
        const choice = decisions[rule.ruleId] ?? 'delete'
        return (
          <div key={rule.ruleId} role="group" aria-label={rule.name} className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="min-w-0 flex-1 font-medium">{rule.name}</span>
            <label className="flex items-center gap-1">
              <input type="radio" name={`rule-decision-${rule.ruleId}`} checked={choice === 'delete'} onChange={() => onChange(rule.ruleId, 'delete')} />
              Delete rule
            </label>
            <label className="flex items-center gap-1">
              <input type="radio" name={`rule-decision-${rule.ruleId}`} checked={choice === 'modify'} onChange={() => onChange(rule.ruleId, 'modify')} />
              Modify rule
            </label>
          </div>
        )
      })}
      <p className="text-muted-foreground">Modify keeps the rule switched off, with what was deleted taken out, so you can edit it.</p>
    </fieldset>
  )
}
