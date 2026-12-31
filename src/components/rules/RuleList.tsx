'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/client'
import { getRules, restoreDefaultRules } from '@/services/food-db'
import { parseHash, useUrlHash } from '@/lib/hash-target'
import { describeSpec, groupRules, libraryNames, partsOfDishes, tagIdsOf, parseSpec, type KnownIds, type Names } from '@/rules'
import type { RuleRecord } from '@/db/client'
import { RuleRow } from './RuleRow'
import { RuleEmptyState } from './RuleEmptyState'
import { RuleMigrationNotice } from './RuleMigrationNotice'
import { RuleCleanupNotice } from '@/components/library/RuleCleanupNotice'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import Link from 'next/link'
import { Plus } from 'lucide-react'

export function RuleList() {
  const rules = useLiveQuery(getRules)
  const components = useLiveQuery(() => db.components.toArray(), [], [])
  const categories = useLiveQuery(() => db.categories.toArray(), [], [])
  // Undefined until loaded, so the defaults (which name parts) are never flagged as referring to missing ones.
  const parts = useLiveQuery(() => db.parts.toArray())
  const tagGroups = useLiveQuery(() => db.tag_groups.toArray())
  const [query, setQuery] = useState('')
  const [restoreMessage, setRestoreMessage] = useState<string | null>(null)

  // Names for descriptions, and the ids that exist, so rules pointing at deleted items are flagged.
  const { names, known } = useMemo(() => {
    const names: Names = libraryNames({ dishes: components, categories, parts: parts ?? [], tagGroups: tagGroups ?? [] })
    const known: KnownIds = {
      components: new Set(components.map((c) => c.id)),
      categories: new Set(categories.map((c) => c.id)),
      parts: new Set((parts ?? []).map((p) => p.id)),
      partOf: partsOfDishes(components),
      // Undefined until loaded, so a rule is never flagged as naming a missing tag before the groups are read.
      ...(tagGroups && { tags: tagIdsOf(tagGroups) }),
    }
    return { names, known }
  }, [components, categories, parts, tagGroups])

  const groups = useMemo(() => groupRules(rules ?? []), [rules])

  // A deep link (`/rules#rule-12`) opens the section holding that rule, scrolls to it and opens its editor.
  // A dish setting is not listed here, so its link goes to the dish that owns it instead.
  const target = parseHash(useUrlHash()).rule
  const targetGroup = target === undefined ? undefined
    : (['defaults', 'mine'] as const).find((g) => groups[g].some((r) => r.id === target))
  const targetOwner = target === undefined ? undefined : groups.dish.find((r) => r.id === target)?.owner_component_id
  useEffect(() => {
    if (targetGroup) document.getElementById(`rule-${target}`)?.scrollIntoView?.({ block: 'center' })
  }, [target, targetGroup])
  useEffect(() => {
    if (targetOwner !== undefined) window.location.replace(`/library#dish-${targetOwner}`)
  }, [targetOwner])

  if (!rules || !parts) return null

  const needle = query.trim().toLowerCase()
  const searching = needle !== ''
  const matches = (rule: RuleRecord) => {
    if (!searching) return true
    const parsed = parseSpec(rule.spec)
    const text = `${rule.name} ${parsed.ok ? describeSpec(parsed.spec, names) : ''}`.toLowerCase()
    return text.includes(needle)
  }
  const mine = groups.mine.filter(matches)
  const defaults = groups.defaults.filter(matches)
  const nothingMatches = searching && mine.length + defaults.length === 0

  // Dish settings belong to the dish (edited in the Library), so they aren't listed or counted here.
  const shown = [...groups.mine, ...groups.defaults]
  const activeCount = shown.filter((r) => r.enabled).length
  const row = (rule: RuleRecord) => <RuleRow key={rule.id} rule={rule} names={names} known={known} highlighted={rule.id === target} />

  async function restore() {
    const added = await restoreDefaultRules()
    setRestoreMessage(added === 0 ? 'All default rules are already there' : `Restored ${added} default ${added === 1 ? 'rule' : 'rules'}`)
  }

  return (
    <main className="px-4 py-8 sm:px-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-[28px] font-semibold font-heading">Rules</h1>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/setup">Guided setup</Link>
          </Button>
          <Button asChild>
            <Link href="/rules/new">
              <Plus className="h-4 w-4 mr-2" />
              Add Rule
            </Link>
          </Button>
        </div>
      </div>
      <RuleMigrationNotice />
      <RuleCleanupNotice />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {shown.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {shown.length} rules · {activeCount} active
          </p>
        )}
        <Input
          type="search"
          aria-label="Search rules"
          placeholder="Search rules…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full sm:w-72"
        />
      </div>
      <Separator className="mb-4" />

      {nothingMatches && <p className="py-8 text-sm text-muted-foreground">No rules match “{query.trim()}”</p>}

      {!nothingMatches && (searching ? mine.length > 0 : true) && (
        <section>
          {(mine.length > 0 || searching) && <h2 className="mb-1 text-lg font-semibold font-heading">Your rules</h2>}
          {mine.length > 0 ? mine.map(row) : <RuleEmptyState />}
        </section>
      )}

      {!nothingMatches && (searching ? defaults.length > 0 : true) && (
        <details className="mt-8" open={searching || targetGroup === 'defaults' ? true : undefined}>
          <summary className="cursor-pointer text-lg font-semibold font-heading">Planner defaults ({defaults.length})</summary>
          <div className="mb-2 mt-1 flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted-foreground">
              What the planner aims for unless a rule says otherwise. Edit, switch off or delete any of them.
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => void restore()}>Restore defaults</Button>
            {restoreMessage && <span role="status" className="text-sm text-muted-foreground">{restoreMessage}</span>}
          </div>
          {defaults.map(row)}
        </details>
      )}
    </main>
  )
}
