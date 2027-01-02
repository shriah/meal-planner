import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** What went wrong, beside what it is about. Draws nothing without a message, so it can be given one that may be missing. */
export function ErrorText({ children, className }: { children: ReactNode; className?: string }) {
  if (!children) return null
  return <p role="alert" className={cn('text-sm text-destructive', className)}>{children}</p>
}
