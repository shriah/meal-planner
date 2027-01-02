import type { Metadata } from 'next'
import { AssistantSettings } from '@/components/settings/AssistantSettings'
import { AccountSection } from '@/components/account/AccountSection'
import { BackupSection } from '@/components/settings/BackupSection'
import { hasAccounts } from '@/services/account-rules'
import { PageTemplate } from '@/components/templates/PageTemplate'

export const metadata: Metadata = { title: 'Settings' }

export default function SettingsPage() {
  return (
    <PageTemplate width="narrow" title="Settings">
      {hasAccounts() && <AccountSection />}
      <BackupSection />
      <AssistantSettings />
    </PageTemplate>
  )
}
