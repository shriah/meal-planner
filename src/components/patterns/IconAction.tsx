import type { ComponentProps } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

interface IconActionProps extends Omit<ComponentProps<typeof Button>, 'children' | 'size' | 'variant' | 'asChild' | 'aria-label'> {
  icon: LucideIcon
  /** What it does, for the tooltip and a screen reader. */
  label: string
}

/** A button that is only an icon, and says what it does when pointed at. */
export function IconAction({ icon: Icon, label, ...props }: IconActionProps) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon" aria-label={label} {...props}>
            <Icon className="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
