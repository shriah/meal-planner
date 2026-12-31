'use client'

import { useSyncExternalStore } from 'react'
import { Copy, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

const noChanges = () => () => {}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success('List copied')
  } catch {
    toast.error('The list could not be copied')
  }
}

/** Sends the list as text through the phone's share sheet where there is one; copying is always there. */
export function ShareListButtons({ text }: { text: string }) {
  const canShare = useSyncExternalStore(noChanges, () => typeof navigator.share === 'function', () => false)

  async function share() {
    try {
      await navigator.share({ title: 'Shopping list', text })
    } catch (error) {
      // Closing the share sheet is not a failure.
      if (error instanceof DOMException && error.name === 'AbortError') return
      await copy(text)
    }
  }

  return (
    <div className="flex gap-2">
      {canShare && (
        <Button type="button" variant="outline" className="h-9 text-sm" onClick={share}><Share2 /> Share</Button>
      )}
      <Button type="button" variant="outline" className="h-9 text-sm" onClick={() => copy(text)}><Copy /> Copy</Button>
    </div>
  )
}
