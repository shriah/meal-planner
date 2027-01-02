'use client'

import type { RuleRecord } from '@/db/client'
import { RuleEditor } from './editor/RuleEditor'
import { SideSheetTemplate } from '@/components/templates/SideSheetTemplate'

export function EditRuleSheet({ rule, open, onOpenChange }: {
  rule: RuleRecord
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <SideSheetTemplate
      open={open}
      onOpenChange={onOpenChange}
      title="Edit rule"
      description="Changes apply the next time a plan is generated."
    >
      {/* Mounted only while open, so it always starts from the stored rule. */}
      {open && (
        <RuleEditor
          ruleId={rule.id}
          initial={{ name: rule.name, spec: rule.spec }}
          onSaved={() => onOpenChange(false)}
          onCancel={() => onOpenChange(false)}
        />
      )}
    </SideSheetTemplate>
  )
}
