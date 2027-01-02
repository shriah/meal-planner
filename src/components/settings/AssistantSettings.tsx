'use client'

import { removeKey, setAssistantOn, useAssistantOn, useHasKey } from '@/assistant/setting'
import { ASSISTANT_DATA_NOTICE } from '@/components/assistant/data-notice'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Section } from '@/components/patterns/Section'

/** The settings page's section for the rules assistant. */
export function AssistantSettings() {
  const on = useAssistantOn()
  const hasKey = useHasKey()

  return (
    <Section id="assistant-settings" title="Rules assistant">
      <p className="text-muted-foreground">
        A chat that answers questions about your rules and plan, and drafts new rules and dishes for you to review.
        It needs your own Gemini key, which you can get from{' '}
        <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="underline underline-offset-4">Google AI Studio</a>.
      </p>
      <p className="text-muted-foreground">
        {ASSISTANT_DATA_NOTICE} With a free key, Google may use what it receives to improve its products, and people may read it.
      </p>
      <div className="flex items-center gap-2">
        <Checkbox id="assistant-on" checked={on} onCheckedChange={(checked) => setAssistantOn(checked === true)} />
        <Label htmlFor="assistant-on" className="text-sm">Use the rules assistant</Label>
      </div>
      {on && <p>Its button is at the top of every page.{!hasKey && ' It asks for your key the first time.'}</p>}
      {hasKey && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Your Gemini key is kept in this browser.</span>
          <Button type="button" variant="outline" size="sm" onClick={removeKey}>Remove key</Button>
        </div>
      )}
    </Section>
  )
}
