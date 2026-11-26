'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { saveComponent } from '@/services/food-db'
import { describeSpec, dayModeOf, parseSpec, specReferences, daysOfMode, linkChanges, linkSlotOf, ownedChanges, readOwned, sameLink, type DayMode, type DishLink, type LinkChange, type RuleRecord } from '@/rules'
import { linkKey, LinkList, useLinkWarnings } from './links/LinkList'
import { LinkPreview } from './links/LinkPreview'
import { cleanScope, linkOptions } from './links/LinkEditor'
import { DAYS, MEALS, type Day, type Meal } from '@/planner'
import { linkNames, ownerPartOf, ShareLibraryLookup, useLibraryLookup } from './LibraryLookup'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import {
  BUILT_IN_BASE_CATEGORY_NAMES,
  BUILT_IN_EXTRA_CATEGORY_NAMES,
  type CategoryRecord,
} from '@/types/category'
import {
  CURRY_CATEGORIES,
  DIETARY_TAGS,
  OCCASION_TAGS,
  PROTEIN_TAGS,
  REGIONAL_TAGS,
  type ComponentRecord,
  type ComponentType,
  type CurryCategory,
  type Frequency,
  type BaseType,
  type ExtraCategory,
  type DietaryTag,
  type ProteinTag,
  type RegionalTag,
  type OccasionTag,
} from '@/types/component'

/** Which days a dish may be planned on; anything but 'any' is stored as an `allowed_days` rule. */
const DAY_MODES: { value: DayMode; label: string }[] = [
  { value: 'any', label: 'Any day' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekends', label: 'Weekends' },
  { value: 'specific', label: 'Specific days' },
]

const FREQUENCY_OPTIONS: { value: Frequency; label: string }[] = [
  { value: 'frequent', label: 'Often' },
  { value: 'normal', label: 'Normal' },
  { value: 'rare', label: 'Rarely' },
]

const SINGULAR_LABEL: Record<ComponentType, string> = {
  base: 'Base',
  curry: 'Curry',
  subzi: 'Subzi',
  extra: 'Extra',
}

interface ComponentFormProps {
  component?: ComponentRecord
  componentType: ComponentType
  onSave: () => void
  onDiscard: () => void
  mode: 'edit' | 'add'
  /** Starting values for a new dish (e.g. from the assistant); ignored when editing. */
  draft?: Partial<ComponentRecord>
  /**
   * Drafted links (e.g. the bases the assistant would serve the dish with). A new dish saves them all; an
   * existing dish gets each one in place of its first stored link of that kind (or added), and saving writes only those.
   */
  draftLinks?: DishLink[]
}

const sameSet = <T,>(a: readonly T[] = [], b: readonly T[] = []) => a.length === b.length && a.every((v) => b.includes(v))

interface FormState {
  name: string
  base_category_id: string
  extra_category_id: string
  /** 'none' when the curry has no type. */
  curry_category: CurryCategory | 'none'
  /** The dish's links once the user has changed one; null keeps what the dish's rules say and writes no link rule. */
  links: DishLink[] | null
  /** The stored links at the first edit; only links that differ from them (matched by rule id) are written. */
  linksBase: DishLink[] | null
  dietary_tags: DietaryTag[]
  protein_tag: ProteinTag
  regional_tags: RegionalTag[]
  occasion_tags: OccasionTag[]
  frequency: Frequency
  day_mode: DayMode
  /** Specific days the dish may be planned on, when day_mode is 'specific'. */
  days: Day[]
  /** Meals the dish may be planned at; none ticked means any meal. */
  meals: Meal[]
  /** Never planned automatically; can still be picked by hand. */
  never_auto: boolean
  /** Days, meals and never-auto as the form showed them when it opened (null for a new dish); only changes are written. */
  settingsBase: { days: Day[]; meals: Meal[]; neverAuto: boolean } | null
}

function initialFormState(
  component: ComponentRecord | undefined,
  componentType: ComponentType,
  ownedRules: RuleRecord[] = [],
  draft?: Partial<ComponentRecord>,
  draftLinks?: DishLink[],
): FormState {
  // Only the days, meals and never-auto are read here; links are read live, so no parts are needed.
  const owned = readOwned(ownedRules, [])
  if (component) {
    return {
      name: component.name,
      base_category_id: componentType === 'base' ? String(component.base_category_id ?? '') : '',
      extra_category_id: componentType === 'extra' ? String(component.extra_category_id ?? '') : '',
      curry_category: component.curry_category ?? 'none',
      links: null,
      linksBase: null,
      dietary_tags: component.dietary_tags,
      protein_tag: component.protein_tag ?? 'none',
      regional_tags: component.regional_tags,
      occasion_tags: component.occasion_tags,
      frequency: component.frequency ?? 'normal',
      day_mode: dayModeOf(owned.days),
      days: owned.days,
      meals: owned.meals,
      never_auto: owned.neverAuto,
      settingsBase: { days: owned.days, meals: owned.meals, neverAuto: owned.neverAuto },
    }
  }
  return {
    name: draft?.name ?? '',
    base_category_id: componentType === 'base' ? String(draft?.base_category_id ?? '') : '',
    extra_category_id: componentType === 'extra' ? String(draft?.extra_category_id ?? '') : '',
    curry_category: componentType === 'curry' ? (draft?.curry_category ?? 'none') : 'none',
    // Drafted links count as edits against nothing stored, so saving writes them all.
    links: draftLinks?.length ? draftLinks : null,
    linksBase: draftLinks?.length ? [] : null,
    dietary_tags: draft?.dietary_tags ?? [],
    protein_tag: draft?.protein_tag ?? 'none',
    regional_tags: draft?.regional_tags ?? [],
    occasion_tags: draft?.occasion_tags ?? [],
    frequency: draft?.frequency ?? 'normal',
    day_mode: 'any',
    days: [],
    meals: [],
    never_auto: false,
    settingsBase: null,
  }
}

function toggleArrayValue<T>(arr: T[], value: T): T[] {
  return arr.includes(value) ? arr.filter(v => v !== value) : [...arr, value]
}

function getBuiltInBaseType(name: string | undefined): BaseType | undefined {
  if (!name) {
    return undefined
  }

  return BUILT_IN_BASE_CATEGORY_NAMES.find((value) => value === name)
}

function getBuiltInExtraCategory(name: string | undefined): ExtraCategory | undefined {
  if (!name) {
    return undefined
  }

  return BUILT_IN_EXTRA_CATEGORY_NAMES.find((value) => value === name)
}

function findCategory(categories: CategoryRecord[] | undefined, id: string) {
  if (!id) {
    return undefined
  }

  return categories?.find((category) => String(category.id) === id)
}

export function ComponentForm({ component, componentType, onSave, onDiscard, mode, draft, draftLinks }: ComponentFormProps) {
  const lookup = useLibraryLookup()
  // Clashing curry types (extra), specific days and meals are stored as rules the component owns.
  const owned = component ? lookup.rules.filter((r) => r.owner_component_id === component.id) : []
  // Start from the stored settings when they are already loaded (inside the library they are), so the form never
  // opens empty and a save cannot clear them.
  const [form, setForm] = useState<FormState>(() =>
    initialFormState(component, componentType, owned, mode === 'add' ? draft : undefined, mode === 'add' ? draftLinks : undefined),
  )
  const [saving, setSaving] = useState(false)
  // An open link editor holds a link that Save would silently drop.
  const [editingLink, setEditingLink] = useState(false)
  const baseCategories = lookup.loaded ? lookup.baseCategories : undefined
  const extraCategories = lookup.loaded ? lookup.extraCategories : undefined
  const storedLinks = readOwned(owned, lookup.parts).links
  const links = form.links ?? storedLinks
  // Save is held back only by a conflict the edits introduced; one already stored still shows as a warning but
  // does not stop unrelated edits from being saved.
  // Until the user picks one, default to the first category of the matching kind.
  const baseCategoryId =
    form.base_category_id || (componentType === 'base' ? String(baseCategories?.[0]?.id ?? '') : '')
  const self = { id: component?.id, name: form.name, part_id: ownerPartOf(lookup, componentType, component?.id) }
  // A base is judged by the category chosen in the form; the baseline by the one stored, so moving it is an edit too.
  const editedSelf = { ...self, ...(componentType === 'base' && baseCategoryId ? { category_id: Number(baseCategoryId) } : {}) }
  const blockingOf = (list: DishLink[], warnings: { link: number; message: string; blocking?: boolean }[]) =>
    warnings.filter((w) => w.blocking).map((w) => `${linkKey(list[w.link], w.link)}|${w.message}`)
  const storedBlocking = blockingOf(form.linksBase ?? storedLinks, useLinkWarnings(self, form.linksBase ?? storedLinks))
  const linkBlocked = blockingOf(links, useLinkWarnings(editedSelf, links)).some((k) => !storedBlocking.includes(k))
  // Stored links that are switched off (as an upgrade may leave a hand-written pairing). One left as stored stays
  // off and is marked so; a changed one is switched on when saved.
  const offRuleIds = owned.filter((r) => !r.enabled).map((r) => r.id)
  const isOff = (l: DishLink) => l.ruleId !== undefined && offRuleIds.includes(l.ruleId)
  const shownOff = links
    .filter((l) => isOff(l) && sameLink(l, (form.linksBase ?? storedLinks).find((b) => b.ruleId === l.ruleId)))
    .map((l) => l.ruleId as number)
  // Hand-written rules (not owned by any dish) that name it, shown read-only with a link to the Rules page.
  const names = linkNames(lookup)
  const mentioning = component
    ? lookup.rules.flatMap((r) => {
        if (r.owner_component_id != null) return []
        const parsed = parseSpec(r.spec)
        if (!parsed.ok || !specReferences(parsed.spec).components.includes(component.id)) return []
        return [{ id: r.id, enabled: r.enabled, text: describeSpec(parsed.spec, names) }]
      })
    : []
  // Re-sync the form when the edited record changes underneath it (e.g. live query update).
  // Adjusting state during render avoids the extra render pass an effect would cause.
  const sourceFormState = initialFormState(component, componentType, owned)
  const sourceKey = JSON.stringify([component?.id, component?.created_at, sourceFormState])
  const [syncedKey, setSyncedKey] = useState(sourceKey)
  if (component && sourceKey !== syncedKey) {
    setSyncedKey(sourceKey)
    setForm(sourceFormState)
  }
  // Drafted links on an existing dish are merged once its stored links have loaded; the updater runs after the
  // resync above, which can fire in the same render.
  const [draftMerged, setDraftMerged] = useState(false)
  if (mode === 'edit' && draftLinks?.length && lookup.loaded && !draftMerged) {
    setDraftMerged(true)
    // A drafted served-with link takes the place of the stored link of its kind: the enabled one, or the first when
    // none is enabled (as propose_pairing reads it). A drafted comes-with link is always a new link.
    const merged = [...storedLinks]
    const added: DishLink[] = []
    const replaced: number[] = []
    const free = (l: DishLink) => l.ruleId !== undefined && !replaced.includes(l.ruleId)
    for (const link of draftLinks) {
      const slot = linkSlotOf(link)
      const same = (l: DishLink) => free(l) && linkSlotOf(l) === slot
      const enabled = merged.findIndex((l) => same(l) && !isOff(l))
      const i = link.mode === 'comes' ? -1 : enabled >= 0 ? enabled : merged.findIndex(same)
      if (i < 0) {
        added.push(link)
        continue
      }
      replaced.push(merged[i].ruleId as number)
      merged[i] = { ...link, ruleId: merged[i].ruleId }
    }
    // A drafted link replaces a switched-off one even when it says the same, so saving switches it on.
    const base = storedLinks.filter((l) => !(isOff(l) && replaced.includes(l.ruleId as number)))
    setForm((s) => ({ ...s, links: [...merged, ...added], linksBase: base }))
  }

  const extraCategoryId =
    form.extra_category_id || (componentType === 'extra' ? String(extraCategories?.[0]?.id ?? '') : '')

  const selectedBaseCategory = findCategory(baseCategories, baseCategoryId)
  const selectedExtraCategory = findCategory(extraCategories, extraCategoryId)
  const canSaveBase = componentType !== 'base' || Boolean(baseCategoryId)
  const canSaveExtra = componentType !== 'extra' || Boolean(extraCategoryId)

  /** The owned-rule and link changes saving would write; the preview plans with exactly these. */
  function pendingChanges() {
    // With nothing chosen, a dish goes with any base, any curry and any day.
    // "Only with" every option and no day or meal limit is the same as no rule.
    const coversAll = (l: DishLink) => {
      const options = linkOptions(lookup, l.target, component?.id)
      return l.mode === 'with' && !cleanScope(l.scope) && options.length > 0 && options.every((o) => l.values.includes(o.value))
    }
    const changes = ownedChanges(componentType, {
      days: daysOfMode(form.day_mode, form.days),
      meals: form.meals,
      neverAuto: form.never_auto,
    })
    // Days, meals and never-auto the user left as shown are not written, so a form that opened with the wrong values
    // cannot clear what is stored.
    const base = form.settingsBase
    if (base) {
      if (sameSet(daysOfMode(form.day_mode, form.days), base.days)) delete changes.allowed_days
      if (sameSet(form.meals, base.meals)) delete changes.allowed_meals
      if (form.never_auto === base.neverAuto) delete changes.exclude
    }
    // Only the links the user changed are written: an unchanged link keeps its stored rule as it is (a hand-edited
    // cost stays), and a rule stored elsewhere since the first edit is not overwritten. A changed link that covers
    // every option means no limit, so its rule is removed (or never added).
    const links: LinkChange[] = form.links
      ? linkChanges(form.linksBase ?? [], form.links).flatMap((c): LinkChange[] => {
          if (c.kind === 'remove' || !coversAll(c.link)) return [c]
          return c.kind === 'update' ? [{ kind: 'remove', ruleId: c.ruleId }] : []
        })
      : []
    return { owned: changes, links }
  }

  async function handleSave() {
    setSaving(true)
    try {
      const record: Omit<ComponentRecord, 'id'> = {
        name: form.name,
        componentType,
        dietary_tags: form.dietary_tags,
        protein_tag: form.protein_tag,
        regional_tags: form.regional_tags,
        occasion_tags: form.occasion_tags,
        frequency: form.frequency,
        created_at: component?.created_at ?? new Date().toISOString(),
        ...(componentType === 'base'
          ? {
              base_category_id: baseCategoryId ? Number(baseCategoryId) : null,
              base_type: getBuiltInBaseType(selectedBaseCategory?.name),
            }
          : {}),
        ...(componentType === 'extra'
          ? {
              extra_category_id: extraCategoryId ? Number(extraCategoryId) : null,
              extra_category: getBuiltInExtraCategory(selectedExtraCategory?.name),
            }
          : {}),
        ...(componentType === 'curry'
          ? { curry_category: form.curry_category === 'none' ? undefined : form.curry_category }
          : {}),
      }

      const changes = pendingChanges()
      const id = mode === 'edit' ? component?.id : undefined
      await saveComponent(id, record, changes.owned, changes.links)
      toast.success(id === undefined ? `${record.name} added to the library` : `${record.name} saved`)
      onSave()
    } finally {
      setSaving(false)
    }
  }

  const singularLabel = SINGULAR_LABEL[componentType]
  const pending = pendingChanges()

  return (
    <div className="space-y-4 py-2">
      {/* Name */}
      <div className="space-y-1">
        <Label htmlFor="comp-name" className="text-xs font-semibold">Name</Label>
        <Input
          id="comp-name"
          value={form.name}
          onChange={e => setForm(s => ({ ...s, name: e.target.value }))}
          placeholder={`${singularLabel} name`}
          required
        />
      </div>

      {/* Base type (Base only) */}
      {componentType === 'base' && (
        <div className="space-y-1">
          <Label className="text-xs font-semibold">Base Category</Label>
          <Select
            value={baseCategoryId}
            onValueChange={value => setForm(s => ({ ...s, base_category_id: value }))}
          >
            <SelectTrigger className="w-full" aria-label="Base Category">
              <SelectValue placeholder={baseCategories ? 'Select a base category' : 'Loading base categories...'} />
            </SelectTrigger>
            <SelectContent>
              {(baseCategories ?? []).map((category) => (
                <SelectItem key={category.id} value={String(category.id)}>
                  {category.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Extra category (Extra only) */}
      {componentType === 'extra' && (
        <div className="space-y-1">
          <Label className="text-xs font-semibold">Extra Category</Label>
          <Select
            value={extraCategoryId}
            onValueChange={value => setForm(s => ({ ...s, extra_category_id: value }))}
          >
            <SelectTrigger className="w-full" aria-label="Extra Category">
              <SelectValue placeholder={extraCategories ? 'Select an extra category' : 'Loading extra categories...'} />
            </SelectTrigger>
            <SelectContent>
              {(extraCategories ?? []).map((category) => (
                <SelectItem key={category.id} value={String(category.id)}>{category.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Curry type (Curry only) */}
      {componentType === 'curry' && (
        <div className="space-y-1">
          <Label className="text-xs font-semibold">Curry Type</Label>
          <Select
            value={form.curry_category}
            onValueChange={value => setForm(s => ({ ...s, curry_category: value as FormState['curry_category'] }))}
          >
            <SelectTrigger className="w-full" aria-label="Curry Type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">none</SelectItem>
              {CURRY_CATEGORIES.map(category => (
                <SelectItem key={category} value={category}>{category}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <Separator />

      {/* Dietary tags */}
      <div className="space-y-1">
        <Label className="text-xs font-semibold">Dietary Tags</Label>
        <div className="flex flex-wrap gap-3">
          {DIETARY_TAGS.map(tag => (
            <label key={tag} className="flex items-center gap-1.5 text-xs cursor-pointer">
              <Checkbox
                checked={form.dietary_tags.includes(tag)}
                onCheckedChange={() =>
                  setForm(s => ({ ...s, dietary_tags: toggleArrayValue(s.dietary_tags, tag) }))
                }
              />
              {tag}
            </label>
          ))}
        </div>
      </div>

      {/* Protein tag */}
      <div className="space-y-1">
        <Label className="text-xs font-semibold">Protein Tag</Label>
        <Select
          value={form.protein_tag}
          onValueChange={val => setForm(s => ({ ...s, protein_tag: val as ProteinTag }))}
        >
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PROTEIN_TAGS.map(pt => (
              <SelectItem key={pt} value={pt}>{pt}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Regional tags */}
      <div className="space-y-1">
        <Label className="text-xs font-semibold">Regional Tags</Label>
        <div className="flex flex-wrap gap-3">
          {REGIONAL_TAGS.map(tag => (
            <label key={tag} className="flex items-center gap-1.5 text-xs cursor-pointer">
              <Checkbox
                checked={form.regional_tags.includes(tag)}
                onCheckedChange={() =>
                  setForm(s => ({ ...s, regional_tags: toggleArrayValue(s.regional_tags, tag) }))
                }
              />
              {tag}
            </label>
          ))}
        </div>
      </div>

      {/* Occasion tags */}
      <div className="space-y-2">
        <Label className="text-xs font-semibold">Occasion Tags</Label>
        <p className="text-xs text-muted-foreground">
          Tags describe a dish; use them in rules, for example “festive dishes only on weekends”.
        </p>
        <div className="space-y-1">
          <div className="flex flex-wrap gap-3">
            {OCCASION_TAGS.map(tag => (
              <label key={tag} className="flex items-center gap-1.5 text-xs cursor-pointer">
                <Checkbox
                  checked={form.occasion_tags.includes(tag)}
                  onCheckedChange={() =>
                    setForm(s => ({ ...s, occasion_tags: toggleArrayValue(s.occasion_tags, tag) }))
                  }
                />
                {tag}
              </label>
            ))}
          </div>
        </div>
      </div>

      {/* Planning: how often, and the pairing and day settings that are stored as rules */}
      <section className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold">Planning</h3>
          <p className="text-xs text-muted-foreground">
            Pairings, days, meals and “never plan automatically” are saved as rules this dish owns, and the planner follows them.
          </p>
        </div>

        <div className="space-y-1">
          <Label className="text-xs font-semibold">How often</Label>
          <Select
            value={form.frequency}
            onValueChange={value => setForm(s => ({ ...s, frequency: value as Frequency }))}
          >
            <SelectTrigger className="w-full" aria-label="How often">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FREQUENCY_OPTIONS.map(option => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

      {/* Goes with / never with: links to the categories of other dishes, stored as rules the dish owns */}
      <div className="space-y-2">
        {/* The list reads the form's lookup rather than querying again. */}
        <ShareLibraryLookup value={lookup}>
          <LinkList
            dishName={form.name}
            componentType={componentType}
            selfId={component?.id}
            baseCategoryId={editedSelf.category_id}
            links={links}
            offRuleIds={shownOff}
            onEditingChange={setEditingLink}
            onChange={(next) => setForm(s => ({ ...s, links: next, linksBase: s.linksBase ?? storedLinks }))}
          />
        </ShareLibraryLookup>
        <LinkPreview dishId={mode === 'edit' ? component?.id : undefined} dishName={form.name} changes={pending.owned} links={pending.links} />
      </div>

      {mentioning.length > 0 && (
        <div className="space-y-1">
          <Label className="text-xs font-semibold">Other rules mentioning this dish</Label>
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {mentioning.map((r) => (
              <li key={r.id}>
                {r.text}{!r.enabled && ' (off)'}{' '}
                <a className="underline" href={`/rules#rule-${r.id}`}>View rule</a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Days and automatic planning, stored as rules the dish owns */}
      <div className="space-y-2">
        <Label className="text-xs font-semibold">Days</Label>
        <Select
          value={form.day_mode}
          onValueChange={value => setForm(s => ({ ...s, day_mode: value as DayMode }))}
        >
          <SelectTrigger className="w-full" aria-label="Days">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DAY_MODES.map(mode => (
              <SelectItem key={mode.value} value={mode.value}>{mode.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {form.day_mode === 'specific' && (
          <div className="space-y-1">
            <span className="text-xs text-muted-foreground">Specific days</span>
            <div className="flex flex-wrap gap-3">
              {DAYS.map(day => (
                <label key={day} className="flex items-center gap-1.5 text-xs cursor-pointer">
                  <Checkbox
                    checked={form.days.includes(day)}
                    onCheckedChange={() =>
                      setForm(s => ({ ...s, days: toggleArrayValue(s.days, day) }))
                    }
                  />
                  {day}
                </label>
              ))}
            </div>
          </div>
        )}
        {componentType === 'base' && (
          <fieldset className="space-y-1">
            <legend className="text-xs font-semibold">Meals</legend>
            <div className="flex flex-wrap gap-3">
              {MEALS.map(meal => (
                <label key={meal} className="flex items-center gap-1.5 text-xs cursor-pointer">
                  <Checkbox
                    checked={form.meals.includes(meal)}
                    onCheckedChange={() => setForm(s => ({ ...s, meals: toggleArrayValue(s.meals, meal) }))}
                  />
                  {meal}
                </label>
              ))}
            </div>
            {form.meals.length === 0 && <p className="text-xs text-muted-foreground">None selected: any meal.</p>}
          </fieldset>
        )}
        <label className="flex items-center gap-1.5 text-xs cursor-pointer">
          <Checkbox
            checked={form.never_auto}
            onCheckedChange={checked => setForm(s => ({ ...s, never_auto: checked === true }))}
          />
          Never plan automatically
        </label>
      </div>
      </section>

      {/* Action buttons */}
      <div className="flex gap-2 pt-2">
        <Button onClick={handleSave} disabled={saving || editingLink || linkBlocked || !form.name.trim() || !canSaveBase || !canSaveExtra}>
          Save {singularLabel}
        </Button>
        <Button variant="ghost" onClick={onDiscard} disabled={saving}>
          Discard changes
        </Button>
        {editingLink && <p className="self-center text-xs text-muted-foreground">Finish or cancel the link first.</p>}
      </div>
    </div>
  )
}
