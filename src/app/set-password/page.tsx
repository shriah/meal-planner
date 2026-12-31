import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { SetPassword } from '@/components/account/SetPassword'
import { hasAccounts } from '@/services/account-rules'

/** Search engines are also told by a header, which also keeps the address from other sites (`next.config.ts`). */
export const metadata: Metadata = { title: 'Choose a password', robots: { index: false, follow: false } }

export default function SetPasswordPage() {
  if (!hasAccounts()) notFound()
  return <SetPassword />
}
