import type { Metadata } from 'next'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ProblemScreen } from '@/components/ProblemScreen'

export const metadata: Metadata = { title: 'Page not found' }

export default function NotFound() {
  return (
    <ProblemScreen title="Page not found" actions={<Button asChild size="lg"><Link href="/">Go to the plan</Link></Button>}>
      <p>There is nothing at this address. The link may be old or mistyped.</p>
    </ProblemScreen>
  )
}
