import type { ReactNode } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ErrorText } from './ErrorText'

interface ConfirmDeleteProps {
  question: string
  /** The word on the button that deletes. */
  confirm?: string
  /** What a screen reader calls that button, where the word alone does not say what goes. */
  confirmLabel?: string
  /** The button that changes nothing: "Keep Dal". */
  keep: string
  onConfirm: () => void
  onKeep: () => void
  /** True while deleting is not possible, such as until its effects are known. */
  confirmDisabled?: boolean
  keepDisabled?: boolean
  error?: string | null
  className?: string
  /** Choices that go with the delete, below the question. */
  children?: ReactNode
}

/** Asks before something is deleted, in place, below what it is about. */
export function ConfirmDelete({
  question, confirm = 'Delete', confirmLabel, keep, onConfirm, onKeep, confirmDisabled, keepDisabled, error, className, children,
}: ConfirmDeleteProps) {
  return (
    <div className={cn('space-y-2', className)}>
      <Alert variant="destructive" className="flex flex-wrap items-center justify-between gap-2 px-3 text-sm">
        <span>{question}</span>
        <div className="flex gap-2">
          <Button type="button" variant="destructive" size="sm" aria-label={confirmLabel} disabled={confirmDisabled} onClick={onConfirm}>{confirm}</Button>
          <Button type="button" variant="ghost" size="sm" className="text-foreground" disabled={keepDisabled} onClick={onKeep}>{keep}</Button>
        </div>
      </Alert>
      <ErrorText>{error}</ErrorText>
      {children}
    </div>
  )
}
