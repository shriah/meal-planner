'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { saveComponent } from '@/services/food-db'
import { describeSpec, dayModeOf, parseSpec, specReferences, daysOfMode, linkChanges, linkSlotOf, ownedChanges, readOwned, sameLink, type DayMode, type DishLink, type LinkChange, type RuleRecord } from '@/rules'
import { linkKey, LinkList, useLinkWarnings } from './links/LinkList'
import { LinkPreview } from './links/LinkPreview'
import { cleanScope, linkOptions } from './links/LinkEditor'
import { DAYS, MEALS, type Day, type Meal } from '@/planner'
import { IngredientsField } from './IngredientsField'
import { linkNames, ShareLibraryLookup, useLibraryLookup } from './LibraryLookup'
import { useKnownIngredients } from './useKnownIngredients'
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
import { addIngredients } from '@/lib/ingredients'
import type { ComponentRecord, Frequency } from '@/types/component'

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

/** The select value for "no category" and "no tag of this group". */
const NONE = 'none'

type Tags = Record<number, number[]>

interface ComponentFormProps {
  component?: ComponentRecord
  /** The part a new dish is added to; for an existing dish, its part (read when the dish has no `part_id`). */
  partId: number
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

/** Tags compared by meaning: value order does not matter, and an empty group is no group. */
const sameTags = (a: Tags = {}, b: Tags = {}) => {
  const filled = (t: Tags) => Object.entries(t).filter(([, ids]) => ids.length > 0)
  const x = filled(a)
  return x.length === filled(b).length && x.every(([group, ids]) => sameSet(ids, b[Number(group)]))
}

interface FormState {
  name: string
  /** The part the user chose; null until changed, so the stored part shows and is not written. */
  part: number | null
  /** The category the user chose ('none' for none); null until changed. Changing the part sets it to 'none'. */
  category: number | typeof NONE | null
  /** The tag groups the user changed (group id -> value ids); null until one is changed. Others keep their stored values. */
  tags: Tags | null
  /** The ingredients once the user has changed them; null keeps the stored ones and writes nothing. */
  ingredients: string[] | null
  /** An ingredient typed and not added yet; saving adds it. */
  ingredientText: string
  /** The dish's links once the user has changed one; null keeps what the dish's rules say and writes no link rule. */
  links: DishLink[] | null
  /** The stored links at the first edit; only links that differ from them (matched by rule id) are written. */
  linksBase: DishLink[] | null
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
  ownedRules: RuleRecord[] = [],
  draft?: Partial<ComponentRecord>,
  draftLinks?: DishLink[],
): FormState {
  // Only the days, meals and never-auto are read here; links are read live, so no parts are needed. The part, category
  // and tags are read live too (edited ?? stored), so nothing here can move the dish.
  const owned = readOwned(ownedRules, [])
  const untouched = { part: null, category: null, tags: null, ingredients: null, ingredientText: '' }
  if (component) {
    return {
      name: component.name,
      ...untouched,
      links: null,
      linksBase: null,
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
    ...untouched,
    // Drafted links count as edits against nothing stored, so saving writes them all.
    links: draftLinks?.length ? draftLinks : null,
    linksBase: draftLinks?.length ? [] : null,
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

export function ComponentForm({ component, partId, onSave, onDiscard, mode, draft, draftLinks }: ComponentFormProps) {
  const lookup = useLibraryLookup()
  // Clashing curry types (extra), specific days and meals are stored as rules the component owns.
  const owned = component ? lookup.rules.filter((r) => r.owner_component_id === component.id) : []
  // Start from the stored settings when they are already loaded (inside the library they are), so the form never
  // opens empty and a save cannot clear them.
  const [form, setForm] = useState<FormState>(() =>
    initialFormState(component, owned, mode === 'add' ? draft : undefined, mode === 'add' ? draftLinks : undefined),
  )
  const [saving, setSaving] = useState(false)
  // An open link editor holds a link that Save would silently drop.
  const [editingLink, setEditingLink] = useState(false)
  // The part, category and tags as stored (a draft's for a new dish), and as shown: the edit where there is one.
  const stored = mode === 'add' ? draft : component
  const storedPart = component?.part_id ?? partId
  const storedCategory = stored?.category_id ?? null
  const storedTags: Tags = stored?.tags ?? {}
  const part = form.part ?? storedPart
  const category = form.category ?? storedCategory ?? NONE
  const shownTags: Tags = { ...storedTags, ...form.tags }
  const storedIngredients = stored?.ingredients ?? []
  const ingredients = form.ingredients ?? storedIngredients
  const knownIngredients = useKnownIngredients(lookup.dishes)
  const parts = lookup.parts
  const isFirstPart = parts.length > 0 && parts[0].id === part
  // A stored meals rule is shown (and written) whatever the dish's part, so one left by a move or a reorder of the
  // parts can be seen and cleared. It is read from the stored rules, so clearing the meals does not hide the setting.
  const storedMeals = owned.some((r) => r.spec.template === 'allowed_meals')
  const showMeals = isFirstPart || storedMeals
  const partCategories = lookup.categories.filter((c) => c.part_id === part)
  const storedLinks = readOwned(owned, lookup.parts).links
  const links = form.links ?? storedLinks
  // The dish is judged by the part and category chosen in the form; the baseline by the stored ones, so moving it is an
  // edit too.
  const self = { id: component?.id, name: form.name, part_id: storedPart, category_id: storedCategory ?? undefined }
  const editedSelf = { ...self, part_id: part, category_id: category === NONE ? undefined : category }
  // Save is held back only by a conflict the edits introduced; one already stored still shows as a warning but
  // does not stop unrelated edits from being saved.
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
  const sourceFormState = initialFormState(component, owned)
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

  /** The owned-rule and link changes saving would write; the preview plans with exactly these. */
  function pendingChanges() {
    // With nothing chosen, a dish goes with any base, any curry and any day.
    // "Only with" every option and no day or meal limit is the same as no rule.
    const coversAll = (l: DishLink) => {
      const options = linkOptions(lookup, l.target, component?.id)
      return l.mode === 'with' && !cleanScope(l.scope) && options.length > 0 && options.every((o) => l.values.includes(o.value))
    }
    const changes = ownedChanges(part, parts, {
      days: daysOfMode(form.day_mode, form.days),
      meals: form.meals,
      neverAuto: form.never_auto,
    }, { storedMeals })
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
      // A new dish is written whole. An existing one gets its name and frequency, and the part, category, tags and ingredients only
      // where they differ from what is stored, so a form that opened before the library loaded cannot move it.
      const categoryId = category === NONE ? null : category
      const newIngredients = addIngredients(ingredients, form.ingredientText, knownIngredients)
      const record = mode === 'add' || !component
        ? {
            name: form.name,
            frequency: form.frequency,
            created_at: new Date().toISOString(),
            part_id: part,
            ...(categoryId !== null && { category_id: categoryId }),
            tags: shownTags,
            ...(newIngredients.length > 0 && { ingredients: newIngredients }),
          }
        : {
            name: form.name,
            frequency: form.frequency,
            ...(part !== storedPart && { part_id: part }),
            ...(categoryId !== storedCategory && { category_id: categoryId }),
            ...(!sameTags(shownTags, storedTags) && { tags: shownTags }),
            ...(!sameSet(newIngredients, storedIngredients) && { ingredients: newIngredients }),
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
          placeholder="Dish name"
          required
        />
      </div>

      {/* Part: moving a dish to another part resets its category; links that now point the wrong way are named below. */}
      <div className="space-y-1">
        <Label className="text-xs font-semibold">Part</Label>
        <Select
          value={String(part)}
          // Another part has other categories, so the category is reset; back on the stored part, the stored one shows again.
          onValueChange={value => setForm(s => ({ ...s, part: Number(value), category: Number(value) === storedPart ? null : NONE }))}
        >
          <SelectTrigger className="w-full" aria-label="Part">
            <SelectValue placeholder={lookup.loaded ? undefined : 'Loading parts...'} />
          </SelectTrigger>
          <SelectContent>
            {parts.map((p) => (
              <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Category: one of the part's categories, or none */}
      <div className="space-y-1">
        <Label className="text-xs font-semibold">Category</Label>
        <Select
          value={String(category)}
          onValueChange={value => setForm(s => ({ ...s, category: value === NONE ? NONE : Number(value) }))}
        >
          <SelectTrigger className="w-full" aria-label="Category">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>None</SelectItem>
            {partCategories.map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <IngredientsField
        value={ingredients}
        text={form.ingredientText}
        known={knownIngredients}
        onChange={({ value, text }) => setForm(s => ({ ...s, ingredientText: text, ...(value && { ingredients: value }) }))}
      />

      <Separator />

      {/* Tags: each group in order, one value (a select) or several (checkboxes) */}
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">
          Tags describe a dish; use them in rules, for example “festive dishes only on weekends”.
        </p>
        {lookup.tagGroups.map((group) => {
          const values = shownTags[group.id] ?? []
          const setValues = (next: number[]) => setForm(s => ({ ...s, tags: { ...s.tags, [group.id]: next } }))
          return group.multiple ? (
            <fieldset key={group.id} className="space-y-1">
              <legend className="text-xs font-semibold">{group.name}</legend>
              <div className="flex flex-wrap gap-3">
                {group.values.map((value) => (
                  <label key={value.id} className="flex items-center gap-1.5 text-xs cursor-pointer">
                    <Checkbox
                      checked={values.includes(value.id)}
                      onCheckedChange={() => setValues(toggleArrayValue(values, value.id))}
                    />
                    {value.name}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <div key={group.id} className="space-y-1">
              <Label className="text-xs font-semibold">{group.name}</Label>
              <Select
                value={values.length ? String(values[0]) : NONE}
                onValueChange={value => setValues(value === NONE ? [] : [Number(value)])}
              >
                <SelectTrigger className="w-full" aria-label={group.name}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>None</SelectItem>
                  {group.values.map((value) => (
                    <SelectItem key={value.id} value={String(value.id)}>{value.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )
        })}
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
            partId={part}
            selfId={component?.id}
            categoryId={editedSelf.category_id}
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

      {/* Days, meals (dishes of the first part, which a meal is built on, and any dish that owns a meals rule) and
          automatic planning, stored as rules the dish owns. */}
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
        {showMeals && (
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
        <Button onClick={handleSave} disabled={saving || editingLink || linkBlocked || !form.name.trim()}>
          Save dish
        </Button>
        <Button variant="ghost" onClick={onDiscard} disabled={saving}>
          Discard changes
        </Button>
        {editingLink && <p className="self-center text-xs text-muted-foreground">Finish or cancel the link first.</p>}
      </div>
    </div>
  )
}
