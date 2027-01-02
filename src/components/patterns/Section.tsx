import { useId, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

interface SectionProps {
  title: string
  /** Links reach the section by it: `/settings#backup`. */
  id?: string
  description?: ReactNode
  icon?: LucideIcon
  /** `small` for one of many on a page, or beside the main content. */
  size?: 'default' | 'small'
  children: ReactNode
}

/** One titled block of a page or sheet. */
export function Section({ title, id, description, icon: Icon, size = 'default', children }: SectionProps) {
  const ownId = useId()
  const headingId = id ?? ownId
  return (
    <section aria-labelledby={headingId} className={cn('text-sm', size === 'small' ? 'space-y-2' : 'space-y-3')}>
      <div className="space-y-1">
        <h2 id={headingId} className={cn('flex scroll-mt-4 items-center gap-2 font-semibold font-heading', size === 'small' ? 'text-sm' : 'text-lg')}>
          {Icon && <span aria-hidden className="rounded-md bg-accent p-1 text-primary-strong"><Icon className="size-4" /></span>}
          {title}
        </h2>
        {description && <p className="text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  )
}
