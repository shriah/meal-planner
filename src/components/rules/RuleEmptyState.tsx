'use client'

import { Section } from '@/components/patterns/Section'
import { RulePresetList } from './RulePresetList'

export function RuleEmptyState() {
  return (
    <Section title="You have not added any rules yet" description="Rules shape what the planner puts on the menu. Add one of these to start:">
      <RulePresetList />
    </Section>
  )
}
