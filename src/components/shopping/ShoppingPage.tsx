'use client'

import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { WeekNavigator } from '@/components/plan/WeekNavigator'
import { useSetupState } from '@/components/setup/useSetup'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { useThisWeek } from '@/lib/this-week'
import { formatWeekLabel } from '@/services/week-utils'
import { shoppingListText, type ShoppingItem } from '@/services/shopping-list'
import { usePlanStore } from '@/stores/plan-store'
import { AddLine } from './AddLine'
import { ShareListButtons } from './ShareListButtons'
import { ShoppingRow } from './ShoppingRow'
import { useShoppingList } from './useShoppingList'

/** What to buy for the week the plan board shows. */
export function ShoppingPage() {
  const weekStart = usePlanStore((s) => s.currentWeekStart)
  const thisWeek = useThisWeek()
  const list = useShoppingList(weekStart)

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-8">
      <WeekNavigator />
      <Separator className="mb-4" />
      {list === undefined ? (
        <p className="animate-pulse text-sm text-muted-foreground">Loading shopping list...</p>
      ) : (
        <Week list={list} weekStart={weekStart} thisWeek={thisWeek} />
      )}
    </div>
  )
}

/** Plans the week shown, once guided setup is out of the way: a library just created is asked its questions first. */
function PlanWeekButton() {
  const setup = useSetupState()
  const isGenerating = usePlanStore((s) => s.isGenerating)
  const generateFresh = usePlanStore((s) => s.generateFresh)
  if (!setup) return null
  if (setup.setup === 'pending') return <Button asChild size="lg" className="text-sm"><Link href="/setup">Plan your first week</Link></Button>
  return (
    <Button size="lg" className="text-sm" disabled={isGenerating} onClick={() => void generateFresh()}>
      {isGenerating ? 'Planning…' : 'Plan this week'}
    </Button>
  )
}

function Week({ list, weekStart, thisWeek }: { list: NonNullable<ReturnType<typeof useShoppingList>>; weekStart: string; thisWeek: string }) {
  const lines = list.sections.flatMap((s) => s.items)
  const all = [...lines, ...list.staples]
  const rows = (items: ShoppingItem[]) => (
    <ul className="divide-y divide-border">
      {items.map((item) => <ShoppingRow key={item.key} item={item} weekStart={weekStart} />)}
    </ul>
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold font-heading">Shopping list</h1>
          {lines.length > 0 && (
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {lines.filter((i) => i.ticked).length} of {lines.length} ticked
            </p>
          )}
        </div>
        {all.some((i) => !i.ticked) && <ShareListButtons text={shoppingListText(list, formatWeekLabel(weekStart))} />}
      </div>

      {!list.planned && (
        <div className="space-y-3 py-4 text-center">
          <h2 className="text-xl font-semibold">Nothing planned for this week</h2>
          {weekStart < thisWeek ? (
            <p className="text-sm text-muted-foreground">No meals were planned, so there is nothing to buy.</p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">Plan it, and what its dishes need is listed here.</p>
              <PlanWeekButton />
            </>
          )}
        </div>
      )}

      {list.missing.length > 0 && (
        <Alert role="status">
          <AlertDescription className="space-y-1 text-sm">
            <p>
              {list.missing.length === 1 ? 'This dish has' : 'These dishes have'} no ingredients yet, so nothing is listed for{' '}
              {list.missing.length === 1 ? 'it' : 'them'}. Open a dish to add them.
            </p>
            <ul className="flex flex-wrap gap-x-4">
              {list.missing.map((d) => (
                <li key={d.id}><Link href={`/library#dish-${d.id}`} className="inline-flex min-h-9 items-center underline">{d.name}</Link></li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <AddLine list={list} weekStart={weekStart} />

      {list.sections.map((section) => (
        <section key={section.id} aria-label={section.label}>
          <h2 className="mb-1 text-sm font-semibold">{section.label}</h2>
          {rows(section.items)}
        </section>
      ))}

      {list.staples.length > 0 && (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 transition-transform group-open:rotate-90" />
            Usually at home ({list.staples.length})
          </summary>
          <p className="mb-1 text-xs text-muted-foreground">Check you have enough. Move one to another group to keep it on the main list.</p>
          {rows(list.staples)}
        </details>
      )}
    </div>
  )
}
