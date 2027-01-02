'use client'

import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { addRule } from '@/services/food-db'
import { getParts, getTagGroups } from '@/services/parts-db'
import { describeSpec, libraryNames, parseSpec } from '@/rules'
import { rulePresets, type RulePreset } from './presets'
import { Panel } from '@/components/patterns/Panel'

/** Ready-made rules. By default a click adds the rule; with `onPick` it hands the preset over instead. */
export function RulePresetList({ onPick }: { onPick?: (preset: RulePreset) => void }) {
  const parts = useLiveQuery(getParts)
  const tagGroups = useLiveQuery(getTagGroups)

  async function pick(preset: RulePreset) {
    if (onPick) return onPick(preset)
    await addRule({ name: preset.name, enabled: true, spec: preset.spec, created_at: new Date().toISOString() })
    toast.success(`Rule “${preset.name}” added`)
  }

  // The presets name parts and tags, so they wait for them.
  if (!parts || !tagGroups) return null
  const names = libraryNames({ dishes: [], categories: [], parts, tagGroups })

  return (
    <div className="space-y-3">
      {rulePresets(parts, tagGroups).map((preset) => {
        const parsed = parseSpec(preset.spec)
        return (
          <Panel key={preset.id} asChild>
            <button
              type="button"
              onClick={() => void pick(preset)}
              className="w-full cursor-pointer p-4 text-left transition-colors hover:bg-muted"
            >
              <p className="text-sm font-medium">{preset.name}</p>
              {parsed.ok && <p className="text-sm text-muted-foreground">{describeSpec(parsed.spec, names)}</p>}
            </button>
          </Panel>
        )
      })}
    </div>
  )
}
