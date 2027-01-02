'use client'

import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { removeOwnLine, setIngredientGroup, setTicked } from '@/services/shopping-db'
import type { ShoppingItem } from '@/services/shopping-list'
import { SHOP_GROUPS, type ShopGroupId } from '@/types/ingredient'

/** One line: tick it off, move it to another shop group, or remove it when the person added it. */
export function ShoppingRow({ item, weekStart }: { item: ShoppingItem; weekStart: string }) {
  // A line the person added is never put away with the things usually at home.
  const groups = SHOP_GROUPS.filter((g) => !(item.own && g.id === 'staples'))
  return (
    <li className="flex items-center pl-3">
      <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 py-1.5">
        <Checkbox
          className="size-5"
          aria-label={item.name}
          checked={item.ticked}
          onCheckedChange={(checked) => void setTicked(weekStart, item.key, checked === true)}
        />
        <span className="min-w-0">
          <span className={cn('block text-sm', item.ticked && 'text-muted-foreground line-through')}>{item.name}</span>
          {item.dishes.length > 0 && <span className="block text-xs text-muted-foreground">for {item.dishes.join(', ')}</span>}
        </span>
      </label>
      <Select value={item.group} onValueChange={(group) => void setIngredientGroup(item.name, group as ShopGroupId)}>
        <SelectTrigger aria-label={`Move ${item.name}`} className="w-11 justify-center border-0 bg-transparent data-[size=default]:h-11 dark:bg-transparent" />
        <SelectContent position="popper" align="end">
          <SelectGroup>
            <SelectLabel>Move to</SelectLabel>
            {groups.map((g) => (
              <SelectItem key={g.id} value={g.id} className="min-h-9 text-sm">{g.label}</SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {item.own && (
        <Button type="button" variant="ghost" className="size-11" aria-label={`Remove ${item.name}`} onClick={() => void removeOwnLine(weekStart, item.key)}>
          <X />
        </Button>
      )}
    </li>
  )
}
