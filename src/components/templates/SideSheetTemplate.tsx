import type { ReactNode } from 'react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

// `SheetContent` sets its own width for a side, which only a class for the same side replaces.
const WIDTHS = {
  medium: 'data-[side=right]:sm:max-w-md',
  wide: 'data-[side=right]:sm:max-w-xl',
}

interface SideSheetTemplateProps {
  title: string
  description: string
  width?: keyof typeof WIDTHS
  /** The button that opens it. Without one, whoever shows the sheet opens it with `open`. */
  trigger?: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: ReactNode
}

/** A task beside the page: what it is stays in view, the rest scrolls. It fills a phone. */
export function SideSheetTemplate({ title, description, width = 'wide', trigger, open, onOpenChange, children }: SideSheetTemplateProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {trigger && <SheetTrigger asChild>{trigger}</SheetTrigger>}
      <SheetContent side="right" className={cn('data-[side=right]:w-full', WIDTHS[width])}>
        <SheetHeader className="border-b pr-14">
          <SheetTitle className="text-lg font-semibold">{title}</SheetTitle>
          <SheetDescription className="text-sm">{description}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6 text-sm">{children}</div>
      </SheetContent>
    </Sheet>
  )
}
