'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { deleteComponent, previewDeleteComponent } from '@/services/food-db'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { RuleDecisions, useAskedRules, useDecisions } from './RuleDecision'

interface DeleteConfirmStripProps {
  componentName: string
  componentId: number
  onDeleted: () => void
  onCancel: () => void
}

export function DeleteConfirmStrip({
  componentName,
  componentId,
  onDeleted,
  onCancel,
}: DeleteConfirmStripProps) {
  const [deleting, setDeleting] = useState(false)
  // Rules that cannot work without this dish: each is deleted unless the person chooses to keep it switched off.
  const asked = useAskedRules(() => previewDeleteComponent(componentId), [componentId])
  const [decisions, decide] = useDecisions(componentId)

  async function handleDelete() {
    setDeleting(true)
    try {
      await deleteComponent(componentId, decisions)
      toast.success(`${componentName} deleted`)
      onDeleted()
    } catch {
      setDeleting(false)
    }
  }

  return (
    <div className="mt-1 space-y-2">
      <Alert variant="destructive" className="flex items-center justify-between gap-2">
        <span className="text-xs">
          Delete {componentName}? This cannot be undone.
        </span>
        <div className="flex gap-2 shrink-0">
          <Button
            variant="destructive"
            size="sm"
            onClick={handleDelete}
            disabled={deleting || asked.rules === undefined}
          >
            Delete
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-foreground hover:text-foreground"
            onClick={onCancel}
            disabled={deleting}
          >
            Keep {componentName}
          </Button>
        </div>
      </Alert>
      {asked.error && <p role="alert" className="text-xs text-destructive">{asked.error}</p>}
      <RuleDecisions rules={asked.rules} decisions={decisions} onChange={decide} />
    </div>
  )
}
