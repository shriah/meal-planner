import type { ReactNode } from 'react'

/** Stands where content will be: what is missing, and how to get it. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 px-4 py-12 text-center">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold font-heading">{title}</h2>
        {children && <p className="max-w-md text-sm text-muted-foreground">{children}</p>}
      </div>
      {action}
    </div>
  )
}
