import { cn } from '@/lib/utils'

/** Marks today, on the board and on a shared plan. */
export function TodayPill({ className }: { className?: string }) {
  return <span className={cn('rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground', className)}>Today</span>
}
