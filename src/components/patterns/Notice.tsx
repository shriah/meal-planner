import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, X, type LucideIcon } from 'lucide-react'
import { Alert } from '@/components/ui/alert'

const ICONS = { warning: AlertTriangle, success: CheckCircle2, info: Info } satisfies Record<string, LucideIcon>

interface NoticeProps {
  variant: keyof typeof ICONS
  title?: string
  /** Gives the notice a button that puts it away. The label says which notice, for a screen reader. */
  dismiss?: { label: string; onDismiss: () => void }
  /** False inside something that is already announced when it changes. */
  announced?: boolean
  children: ReactNode
}

/** A message about the page: something to look at, something that worked, or something good to know. */
export function Notice({ variant, title, dismiss, announced = true, children }: NoticeProps) {
  const Icon = ICONS[variant]
  return (
    <Alert variant={variant} role={announced ? 'status' : undefined} className="flex items-start gap-3 px-4 py-3 text-sm">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="font-medium">{title}</p>}
        {children}
      </div>
      {dismiss && (
        <button type="button" onClick={dismiss.onDismiss} aria-label={dismiss.label} className="shrink-0 rounded p-1 hover:bg-card">
          <X className="size-4" />
        </button>
      )}
    </Alert>
  )
}
