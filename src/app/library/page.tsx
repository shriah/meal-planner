import type { Metadata } from 'next'
import { ComponentLibrary } from '@/components/library/ComponentLibrary'

export const metadata: Metadata = { title: 'Meal Library' }

export default function LibraryPage() {
  return <ComponentLibrary />
}
