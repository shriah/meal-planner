'use client'

import { Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { addIngredients, suggestIngredients } from '@/lib/ingredients'

interface IngredientsFieldProps {
  value: readonly string[]
  /** What is typed and not added yet; the form holds it so that saving does not lose it. */
  text: string
  /** Names already in use, to suggest and to keep one spelling. */
  known: readonly string[]
  onChange: (next: { value?: string[]; text: string }) => void
}

/** Ingredient names as chips, with one box to add more: Enter, a comma, Add or a suggestion adds what is typed. */
export function IngredientsField({ value, text, known, onChange }: IngredientsFieldProps) {
  const add = (typed: string) => onChange({ value: addIngredients(value, typed, known), text: '' })
  const suggestions = suggestIngredients(text, value, known)

  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <Label htmlFor="comp-ingredients" className="text-xs font-semibold">Ingredients</Label>
        <p className="text-xs text-muted-foreground">What you buy for this dish, for the shopping list.</p>
      </div>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Ingredients of this dish">
          {value.map((name) => (
            <li key={name} className="flex items-center rounded-md bg-secondary pl-2.5 text-sm text-secondary-foreground">
              {name}
              <button
                type="button"
                aria-label={`Remove ${name}`}
                className="flex size-9 items-center justify-center text-muted-foreground hover:text-foreground"
                onClick={() => onChange({ value: value.filter((v) => v !== name), text })}
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          id="comp-ingredients"
          className="h-9 text-sm"
          value={text}
          placeholder="Add an ingredient"
          autoComplete="off"
          enterKeyHint="enter"
          onChange={(e) => {
            // Phone keyboards may not report the comma as a key, so it is looked for in the text.
            const typed = e.target.value.trimStart()
            const comma = typed.lastIndexOf(',')
            if (comma < 0) onChange({ text: typed })
            else onChange({ value: addIngredients(value, typed.slice(0, comma), known), text: typed.slice(comma + 1).trimStart() })
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            add(text)
          }}
        />
        <Button type="button" variant="outline" className="h-9" disabled={!text.trim()} onClick={() => add(text)}>
          <Plus /> Add
        </Button>
      </div>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Suggestions">
          {suggestions.map((name) => (
            <Button
              key={name}
              type="button"
              variant="outline"
              className="h-9 text-sm font-normal"
              // Keeps the focus, and so the phone's keyboard, on the text box.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add(name)}
            >
              {name}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
