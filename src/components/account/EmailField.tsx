import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export function EmailField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm">Email</Label>
      <Input id={id} type="email" required autoComplete="username" className="h-9 text-sm md:text-sm" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}
