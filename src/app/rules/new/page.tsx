'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Draft } from '@/rules'
import { RuleEditor } from '@/components/rules/editor/RuleEditor'
import { RulePresetList } from '@/components/rules/RulePresetList'
import { Section } from '@/components/patterns/Section'
import { PageTemplate } from '@/components/templates/PageTemplate'

export default function NewRulePage() {
  const router = useRouter()
  // Picking a preset remounts the editor with that preset as its starting point.
  const [start, setStart] = useState<{ key: number; draft?: Draft }>({ key: 0 })

  return (
    <PageTemplate title="Add a rule">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <RuleEditor
          key={start.key}
          initial={start.draft}
          onSaved={() => router.push('/rules')}
          onCancel={() => router.push('/rules')}
        />
        <Section size="small" title="Start from a ready-made rule">
          <RulePresetList onPick={(preset) => setStart((s) => ({ key: s.key + 1, draft: { name: preset.name, spec: preset.spec } }))} />
        </Section>
      </div>
    </PageTemplate>
  )
}
