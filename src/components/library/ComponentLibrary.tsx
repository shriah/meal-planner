'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/client'
import { parseHash, useUrlHash } from '@/lib/hash-target'
import { getParts } from '@/services/parts-db'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CategoryManager } from './CategoryManager'
import { ComponentTab } from './ComponentTab'
import { PartsManager } from './PartsManager'
import { RuleCleanupNotice } from './RuleCleanupNotice'
import { TagGroupsManager } from './TagGroupsManager'

export function ComponentLibrary() {
  // One tab per part, in part order.
  const parts = useLiveQuery(getParts, [], undefined)
  // A deep link (`/library#dish-3`) opens the tab of that dish's part and expands it.
  const hash = useUrlHash()
  const dishId = parseHash(hash).dish
  const dish = useLiveQuery(() => (dishId === undefined ? undefined : db.components.get(dishId)), [dishId])
  const [picked, setPicked] = useState<{ forHash: string; part: number } | null>(null)
  // Remember where the dish was found, so deleting it does not move the user to another tab.
  const [found, setFound] = useState<{ forHash: string; part: number } | null>(null)
  const dishPartId = dish && parts ? dish.part_id : undefined
  if (dishPartId !== undefined && (found?.forHash !== hash || found.part !== dishPartId)) {
    setFound({ forHash: hash, part: dishPartId })
  }
  const dishTab = found?.forHash === hash ? found.part : undefined
  const wanted = picked?.forHash === hash ? picked.part : dishTab
  // A part that is gone (deleted) or not yet loaded falls back to the first part.
  const tab = parts?.some((p) => p.id === wanted) ? wanted : parts?.[0]?.id

  return (
    <div className="min-w-80 px-4 py-8 sm:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[28px] font-semibold leading-[1.2]">Component Library</h1>
        <div className="flex flex-wrap gap-2">
          <PartsManager />
          <CategoryManager />
          <TagGroupsManager />
        </div>
      </div>
      <RuleCleanupNotice />
      {parts && tab !== undefined && (
        <Tabs value={String(tab)} onValueChange={(value) => setPicked({ forHash: hash, part: Number(value) })}>
          <TabsList className="max-w-full justify-start overflow-x-auto group-data-horizontal/tabs:h-11">
            {parts.map(p => (
              <TabsTrigger key={p.id} value={String(p.id)} className="h-full shrink-0 px-3 text-sm">{p.name}</TabsTrigger>
            ))}
          </TabsList>
          {parts.map(p => (
            <TabsContent key={p.id} value={String(p.id)}>
              <ComponentTab partId={p.id} label={p.name} focusId={dishTab === p.id ? dishId : undefined} />
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  )
}
