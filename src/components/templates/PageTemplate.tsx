import type { ComponentProps, ReactNode } from 'react'
import { PageHeader } from '@/components/patterns/PageHeader'
import { cn } from '@/lib/utils'

export interface PageTemplateProps extends ComponentProps<typeof PageHeader> {
  /** `narrow` for a page that is read or filled in, from top to bottom. */
  width?: 'full' | 'narrow'
  /** Stands above the title. */
  above?: ReactNode
  children: ReactNode
}

/** Any page of the app, inside the frame that has the menu: its header, then its blocks one below the other. */
export function PageTemplate({ width = 'full', above, children, ...header }: PageTemplateProps) {
  return (
    <div className={cn('px-4 py-8 sm:px-8', width === 'narrow' && 'mx-auto max-w-2xl')}>
      {above}
      <div className="space-y-6">
        <PageHeader {...header} />
        {children}
      </div>
    </div>
  )
}
