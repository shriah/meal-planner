'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { deleteComponent, previewDeleteComponent } from '@/services/food-db'
import { RuleDecisions, useAskedRules, useDecisions } from './RuleDecision'
import { ConfirmDelete } from '@/components/patterns/ConfirmDelete'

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
    <ConfirmDelete
      className="px-4 pb-3"
      question={`Delete ${componentName}? This cannot be undone.`}
      keep={`Keep ${componentName}`}
      onConfirm={() => void handleDelete()}
      onKeep={onCancel}
      confirmDisabled={deleting || asked.rules === undefined}
      keepDisabled={deleting}
      error={asked.error}
    >
      <RuleDecisions rules={asked.rules} decisions={decisions} onChange={decide} />
    </ConfirmDelete>
  )
}
