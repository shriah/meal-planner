import type { Metadata } from 'next'
import { RuleList } from '@/components/rules/RuleList'

export const metadata: Metadata = { title: 'Rules' }

export default function RulesPage() {
  return <RuleList />
}
