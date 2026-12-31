import { BackupSection } from '@/components/settings/BackupSection'

export default function SettingsPage() {
  return (
    <div className="max-w-2xl px-4 py-8 sm:px-8">
      <h1 className="mb-6 text-[28px] font-semibold font-heading">Settings</h1>
      <div className="space-y-8">
        <BackupSection />
      </div>
    </div>
  )
}
