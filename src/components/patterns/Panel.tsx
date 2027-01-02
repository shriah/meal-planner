import type { ComponentProps } from 'react'
import { Slot } from 'radix-ui'
import { cn } from '@/lib/utils'

interface PanelProps extends ComponentProps<'div'> {
  /** A line between its children: for a list of rows. */
  divided?: boolean
  /** Draws the panel as its one child, such as a `<ul>` or a button. */
  asChild?: boolean
}

/** A white card on the page. Rows bring their own padding; anything else is given it with `className`. */
export function Panel({ divided = false, asChild = false, className, ...props }: PanelProps) {
  const Comp = asChild ? Slot.Root : 'div'
  return <Comp className={cn('rounded-md border bg-card', divided && 'divide-y overflow-hidden', className)} {...props} />
}
