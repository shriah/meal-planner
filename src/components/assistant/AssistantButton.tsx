'use client'

import { useState } from 'react'
import { MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AssistantPanel } from './AssistantPanel'
import { SideSheetTemplate } from '@/components/templates/SideSheetTemplate'

/** "Ask assistant" button and its side sheet; lives in the app nav so every page has it. */
export function AssistantButton() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <MessageSquare className="h-4 w-4 sm:mr-2" />
        {/* A phone's nav has room for the icon only. */}
        <span className="sr-only sm:not-sr-only">Ask assistant</span>
      </Button>
      <SideSheetTemplate
        open={open}
        onOpenChange={setOpen}
        title="Rules assistant"
        description="Ask about your rules, dishes and plan. Drafts are only saved when you review and save them."
      >
        {/* Mounted only while open: closing drops the conversation and cancels a running request. */}
        {open && <AssistantPanel />}
      </SideSheetTemplate>
    </>
  )
}
