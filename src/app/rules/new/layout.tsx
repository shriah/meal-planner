import type { Metadata } from 'next'

// The page is a client component, which cannot set its own title.
export const metadata: Metadata = { title: 'New rule' }

export default function NewRuleLayout({ children }: { children: React.ReactNode }) {
  return children
}
