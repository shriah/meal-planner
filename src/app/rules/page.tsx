import type { Metadata } from 'next'
import { RuleList } from '@/components/rules/RuleList'
import { SetupGate } from '@/components/setup/SetupGate'

export const metadata: Metadata = { title: 'Rules' }

export default function RulesPage() {
  return <SetupGate><RuleList /></SetupGate>
}
