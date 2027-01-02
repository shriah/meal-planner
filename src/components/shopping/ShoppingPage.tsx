'use client'

import Link from 'next/link'
import { Apple, ChevronRight, CookingPot, Fish, House, Milk, ShoppingBasket, Wheat, type LucideIcon } from 'lucide-react'
import { useSetupState } from '@/components/setup/useSetup'
import { Button } from '@/components/ui/button'
import { useThisWeek } from '@/lib/this-week'
import { formatWeekLabel } from '@/services/week-utils'
import { shoppingListText, type ShoppingItem } from '@/services/shopping-list'
import { usePlanStore } from '@/stores/plan-store'
import { AddLine } from './AddLine'
import { ShareListButtons } from './ShareListButtons'
import { ShoppingRow } from './ShoppingRow'
import { useShoppingList } from './useShoppingList'
import { EmptyState } from '@/components/patterns/EmptyState'
import { Notice } from '@/components/patterns/Notice'
import { Panel } from '@/components/patterns/Panel'
import { Section } from '@/components/patterns/Section'
import { WeekPageTemplate } from '@/components/templates/WeekPageTemplate'
import type { ShopGroupId } from '@/types/ingredient'

const GROUP_ICONS: Record<ShopGroupId, LucideIcon> = {
  vegetables: Apple,
  dairy: Milk,
  meat: Fish,
  grains: Wheat,
  groceries: CookingPot,
  other: ShoppingBasket,
  staples: House,
}

/** What to buy for the week the plan board shows. */
export function ShoppingPage() {
  const weekStart = usePlanStore((s) => s.currentWeekStart)
  const thisWeek = useThisWeek()
  const list = useShoppingList(weekStart)

  const lines = list?.sections.flatMap((s) => s.items) ?? []
  const open = list && [...lines, ...list.staples].some((i) => !i.ticked)

  return (
    <WeekPageTemplate
      width="narrow"
      title="Shopping list"
      description={lines.length > 0 && <span aria-live="polite">{lines.filter((i) => i.ticked).length} of {lines.length} ticked</span>}
      actions={open && <ShareListButtons text={shoppingListText(list, formatWeekLabel(weekStart))} />}
    >
      {list === undefined ? (
        <p className="animate-pulse text-sm text-muted-foreground">Loading shopping list...</p>
      ) : (
        <Week list={list} weekStart={weekStart} thisWeek={thisWeek} />
      )}
    </WeekPageTemplate>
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
  const rows = (items: ShoppingItem[]) => (
    <Panel divided asChild>
      <ul>{items.map((item) => <ShoppingRow key={item.key} item={item} weekStart={weekStart} />)}</ul>
    </Panel>
  )

  return (
    <>
      {!list.planned && (weekStart < thisWeek
        ? <EmptyState title="Nothing planned for this week">No meals were planned, so there is nothing to buy.</EmptyState>
        : <EmptyState title="Nothing planned for this week" action={<PlanWeekButton />}>Plan it, and what its dishes need is listed here.</EmptyState>
      )}

      {list.missing.length > 0 && (
        <Notice variant="info">
          <p>
            {list.missing.length === 1 ? 'This dish has' : 'These dishes have'} no ingredients yet, so nothing is listed for{' '}
            {list.missing.length === 1 ? 'it' : 'them'}. Open a dish to add them.
          </p>
          <ul className="flex flex-wrap gap-x-4">
            {list.missing.map((d) => (
              <li key={d.id}><Link href={`/library#dish-${d.id}`} className="inline-flex min-h-9 items-center underline">{d.name}</Link></li>
            ))}
          </ul>
        </Notice>
      )}

      <AddLine list={list} weekStart={weekStart} />

      {list.sections.map((section) => (
        <Section key={section.id} size="small" title={section.label} icon={GROUP_ICONS[section.id]}>{rows(section.items)}</Section>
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
    </>
  )
}
