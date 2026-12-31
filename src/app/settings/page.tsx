import type { Metadata } from 'next'
import { AssistantSettings } from '@/components/settings/AssistantSettings'

export const metadata: Metadata = { title: 'Settings' }

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-8 px-4 py-8 sm:px-8">
      <h1 className="text-[28px] font-semibold font-heading">Settings</h1>
      <AssistantSettings />
    </div>
  )
}
