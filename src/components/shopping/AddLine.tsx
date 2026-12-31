'use client'

import { useState } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ingredientKey } from '@/lib/ingredients'
import { addOwnLine } from '@/services/shopping-db'
import type { ShoppingList } from '@/services/shopping-list'

/** Adds a line of the person's own. */
export function AddLine({ list, weekStart }: { list: ShoppingList; weekStart: string }) {
  const [text, setText] = useState('')

  async function add() {
    const listed = list.sections.flatMap((s) => s.items).find((i) => i.key === ingredientKey(text))
    if (listed && !listed.ticked) toast.success(`${listed.name} is already on the list`)
    else await addOwnLine(weekStart, text)
    setText('')
  }

  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void add() }}>
      <Input
        aria-label="Add to the list"
        placeholder="Add something else"
        className="h-9 text-sm md:text-sm"
        autoComplete="off"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <Button type="submit" variant="outline" className="h-9 text-sm" disabled={!text.trim()}><Plus /> Add</Button>
    </form>
  )
}
