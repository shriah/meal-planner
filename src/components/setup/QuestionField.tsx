'use client'

import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Toggle } from '@/components/ui/toggle'
import { cn } from '@/lib/utils'
import type { AskedQuestion, Choice } from '@/setup/questions'

interface QuestionFieldProps extends AskedQuestion {
  value: readonly string[]
  onChange: (ids: string[]) => void
}

function Chips({ choices, value, onChange, week = false }: {
  choices: readonly Choice[]
  value: readonly string[]
  onChange: (ids: string[]) => void
  /** The days of a week, side by side in one row. */
  week?: boolean
}) {
  return (
    <div className={week ? 'grid grid-cols-7 gap-1' : 'flex flex-wrap gap-2'}>
      {choices.map((c) => (
        <Toggle
          key={c.id}
          variant="outline"
          pressed={value.includes(c.id)}
          onPressedChange={(on) => onChange(on ? [...value, c.id] : value.filter((id) => id !== c.id))}
          className={cn('h-11 px-3 text-sm data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground', week ? 'min-w-0 px-0' : 'min-w-11')}
        >
          {c.label}
        </Toggle>
      ))}
    </div>
  )
}

function DishPicker({ choices, value, onChange }: { choices: readonly Choice[]; value: readonly string[]; onChange: (ids: string[]) => void }) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const shown = choices.filter((c) => c.label.toLowerCase().includes(needle))
  const groups = [...new Set(shown.map((c) => c.group ?? ''))]
  const chosen = choices.filter((c) => value.includes(c.id)).map((c) => c.label)
  return (
    <div className="space-y-4">
      <Input type="search" aria-label="Search dishes" placeholder="Search dishes…" value={query} onChange={(e) => setQuery(e.target.value)} className="h-11 text-base md:text-sm" />
      <p role="status" className="text-sm">{chosen.length ? `Left out: ${chosen.join(', ')}` : 'Nothing left out'}</p>
      {shown.length === 0 && <p className="text-sm text-muted-foreground">No dish matches “{query.trim()}”</p>}
      {groups.map((group) => (
        <div key={group} role="group" aria-label={group} className="space-y-2">
          <h3 className="text-sm text-muted-foreground">{group}</h3>
          <Chips choices={shown.filter((c) => (c.group ?? '') === group)} value={value} onChange={onChange} />
        </div>
      ))}
    </div>
  )
}

/** One question of guided setup, drawn from its data. */
export function QuestionField({ question, choices, value, onChange }: QuestionFieldProps) {
  const id = useId()
  return (
    <section role={question.pick === 'one' ? undefined : 'group'} aria-labelledby={`${id}-label`} className="space-y-2">
      <h2 id={`${id}-label`} className="text-sm font-semibold">{question.label}</h2>
      {question.help && <p className="text-sm text-muted-foreground">{question.help}</p>}
      {question.pick === 'one' && (
        <RadioGroup aria-labelledby={`${id}-label`} value={value[0] ?? ''} onValueChange={(v) => onChange([v])} className="grid gap-2">
          {choices.map((c) => (
            <label key={c.id} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-input px-3 py-2 text-sm has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary/15">
              <RadioGroupItem value={c.id} />
              <span>
                <span className="font-medium">{c.label}</span>
                {c.hint && <span className="block text-muted-foreground">{c.hint}</span>}
              </span>
            </label>
          ))}
        </RadioGroup>
      )}
      {(question.pick === 'many' || question.pick === 'days') && <Chips choices={choices} value={value} onChange={onChange} week={question.pick === 'days'} />}
      {question.pick === 'dishes' && <DishPicker choices={choices} value={value} onChange={onChange} />}
    </section>
  )
}
