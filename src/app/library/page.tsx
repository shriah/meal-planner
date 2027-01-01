import type { Metadata } from 'next'
import { ComponentLibrary } from '@/components/library/ComponentLibrary'
import { SetupGate } from '@/components/setup/SetupGate'

export const metadata: Metadata = { title: 'Meal Library' }

export default function LibraryPage() {
  return <SetupGate><ComponentLibrary /></SetupGate>
}
