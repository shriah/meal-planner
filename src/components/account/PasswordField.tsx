'use client'

import { useId, useState } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '@/services/account-rules'

/** A password. A new one can be shown, to check it before it is set. */
export function PasswordField({ label, value, onChange, isNew = false }: {
  label: string
  value: string
  onChange: (value: string) => void
  isNew?: boolean
}) {
  const id = useId()
  const [shown, setShown] = useState(false)

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm">{label}</Label>
      <Input
        id={id}
        type={shown ? 'text' : 'password'}
        required
        minLength={isNew ? MIN_PASSWORD_LENGTH : undefined}
        maxLength={MAX_PASSWORD_LENGTH}
        autoComplete={isNew ? 'new-password' : 'current-password'}
        aria-describedby={isNew ? `${id}-hint` : undefined}
        className="h-9 text-sm md:text-sm"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {isNew && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">At least {MIN_PASSWORD_LENGTH} characters. A few unrelated words are good.</p>
          <div className="flex items-center gap-2">
            <Checkbox id={`${id}-show`} checked={shown} onCheckedChange={(checked) => setShown(checked === true)} />
            <Label htmlFor={`${id}-show`} className="text-xs">Show password</Label>
          </div>
        </div>
      )}
    </div>
  )
}
