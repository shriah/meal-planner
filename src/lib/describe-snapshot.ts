import { summariseSnapshot, type Snapshot } from '@/services/snapshot-format'

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "46 dishes, 12 rules and 1 planned week" */
export function holds(snapshot: Snapshot): string {
  const { dishes, rules, weeks } = summariseSnapshot(snapshot)
  return `${count(dishes, 'dish', 'dishes')}, ${count(rules, 'rule', 'rules')} and ${count(weeks, 'planned week', 'planned weeks')}`
}

export const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
