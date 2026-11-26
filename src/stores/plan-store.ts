'use client'
import { create } from 'zustand'
import type { LegacyWeeklyPlan as WeeklyPlan, DayOfWeek } from '@/types/plan'
import type { MealSlot } from '@/types/preferences'
import { getISOWeekStart, addWeeks, formatWeekLabel } from '@/services/week-utils'
import { generatePlan, loadPlanningInput } from '@/services/planning'
import { pairedSides, type PlanProblem, type PairedSide } from '@/services/plan-generation'
import { mealPins, pinsForMeal, settleMeal, type MealPick } from '@/services/pins'
import { singleParts, type RuleIssue } from '@/rules'
import { legacyPartIds } from '@/db/parts'
import { upgradeLocks, upgradeSlot } from '@/db/plan-upgrade'
import { toPartPlan } from '@/services/legacy-slots'
import {
  getLegacyActivePlan as getActivePlan, getLegacyWeekPlan as getWeekPlan, legacyPinsFromLocks, saveLegacyWeekPlan as saveWeekPlan,
  storedLegacyParts, toLegacyOutcome, type LegacyOutcome,
} from './legacy-plan'
import type { ExportPlanPayload } from '@/services/export-template'

type LockableComponent = 'base' | 'curry' | 'subzi' | 'extras'
export type LockKey = `${DayOfWeek}-${MealSlot}-${LockableComponent}`

interface PlanStore {
  plan: WeeklyPlan | null
  locks: Record<string, boolean>
  /** What the last generated plan could not satisfy. */
  problems: PlanProblem[]
  /** Rules that were skipped during the last generation. */
  ruleIssues: RuleIssue[]
  /** Sides in the current plan that a pairing brought, with the base that brought them. */
  paired: PairedSide[]
  /** The last Generate or Regenerate hit the safety cap on search time. Not saved with the plan. */
  stoppedEarly: boolean
  isGenerating: boolean
  hydrated: boolean
  problemsDismissed: boolean
  currentWeekStart: string
  isReadOnly: boolean
  isExporting: boolean
  exportError: string | null

  initFromDB: () => Promise<void>
  setLock: (key: LockKey, locked: boolean) => void
  lockDay: (day: DayOfWeek) => void
  unlockDay: (day: DayOfWeek) => void
  swapComponent: (day: DayOfWeek, slot: MealSlot, componentType: LockableComponent, componentId: number) => void
  regenerate: () => Promise<void>
  generateFresh: () => Promise<void>
  dismissProblems: () => void
  navigateToWeek: (weekStart: string) => Promise<void>
  exportPlan: (componentNames: Record<number, string>) => Promise<void>
}

const ALL_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner']
const ALL_LOCKABLE: LockableComponent[] = ['base', 'curry', 'subzi', 'extras']

export const usePlanStore = create<PlanStore>((set, get) => {
  function applyOutcome(outcome: LegacyOutcome, weekStart: string) {
    set({ plan: outcome.plan, problems: outcome.problems, ruleIssues: outcome.ruleIssues, paired: outcome.paired, stoppedEarly: outcome.stoppedEarly, isGenerating: false })
    saveWeekPlan(weekStart, outcome.plan, get().locks)
  }

  // A stored plan carries no pairings, so they are worked out from the rules as they are now (as the
  // assistant does). A plan or week loaded meanwhile makes this stale.
  async function loadPaired(plan: WeeklyPlan | null, weekStart: string) {
    if (!plan) return
    let paired: PairedSide[]
    try {
      const input = await loadPlanningInput()
      paired = pairedSides(input, toPartPlan(plan, legacyPartIds(input.parts)))
    } catch {
      return
    }
    const now = get()
    if (now.plan !== plan || now.currentWeekStart !== weekStart) return
    set({ paired })
  }

  // A dish picked by hand re-plans its meal with the pick pinned, so the dishes it brings follow every rule. Other
  // meals and locked parts stay. A picked base frees the meal's other parts. Any other pick keeps them as they were
  // and adds only what the pick brings: a first pass finds what it brings, a second pins the meal as settled.
  async function replanMeal(day: DayOfWeek, slot: MealSlot, part: LockableComponent, id: number) {
    const { plan, locks, currentWeekStart } = get()
    if (!plan) return
    const i = plan.slots.findIndex(s => s.day === day && s.meal_slot === slot)
    // The meal as picked by hand: any later change to it (or a whole new plan) makes this re-plan stale.
    const picked = plan.slots[i]
    if (!picked) return
    let outcome: LegacyOutcome
    try {
      // Bridge: the store holds legacy meals and role locks; pins and plans work by part and dish locks.
      const input = await loadPlanningInput()
      const legacy = legacyPartIds(input.parts)
      const byPart = toPartPlan(plan, legacy)
      const dishLocks = upgradeLocks(locks, plan.slots)
      const key = `${day}-${slot}` as const
      // The swap already put the pick in its part, so the pick is added to what is locked there.
      const pick: MealPick = { part: legacy[part === 'extras' ? 'extra' : part], id }
      let found = await generatePlan({ pins: pinsForMeal(byPart, dishLocks, input.library, input.parts, key, pick) })
      if (part !== 'base') {
        const meal = found.plan.slots.find(s => s.day === day && s.meal_slot === slot)
        const mine = upgradeSlot(picked, legacy)
        const settled = meal ? settleMeal(mine, pick, meal, found.paired, singleParts(input.parts, input.rules)) : mine
        // The second pass holds the settled meal exactly, every part.
        const settledPlan = { slots: byPart.slots.map((s, j) => (j === i ? settled : s)) }
        found = await generatePlan({ pins: { ...pinsForMeal(settledPlan, dishLocks, input.library, input.parts, key), [key]: mealPins(settled, input.parts) } })
      }
      outcome = toLegacyOutcome(found, legacy)
    } catch {
      return
    }
    const planned = outcome.plan.slots.find(s => s.day === day && s.meal_slot === slot)
    const now = get()
    if (!planned || !now.plan || now.isGenerating || now.plan.slots[i] !== picked || now.currentWeekStart !== currentWeekStart) return
    const slots = [...now.plan.slots]
    slots[i] = planned
    set({
      plan: { slots },
      problems: outcome.problems,
      ruleIssues: outcome.ruleIssues,
      paired: [...now.paired.filter(p => !(p.day === day && p.meal === slot)), ...outcome.paired.filter(p => p.day === day && p.meal === slot)],
    })
    saveWeekPlan(currentWeekStart, { slots }, now.locks)
  }

  return {
    plan: null,
    locks: {},
    problems: [],
    ruleIssues: [],
    paired: [],
    stoppedEarly: false,
    isGenerating: false,
    hydrated: false,
    problemsDismissed: false,
    currentWeekStart: getISOWeekStart(new Date()),
    isReadOnly: false,
    isExporting: false,
    exportError: null,

    initFromDB: async () => {
      const record = await getActivePlan()
      const currentWeekStart = getISOWeekStart(new Date())
      const plan = record?.plan ?? null
      set({
        plan,
        locks: record?.locks ?? {},
        hydrated: true,
        currentWeekStart,
        isReadOnly: false,
      })
      await loadPaired(plan, currentWeekStart)
    },

    setLock: (key, locked) => {
      const newLocks = { ...get().locks, [key]: locked }
      set({ locks: newLocks })
      const { plan, currentWeekStart } = get()
      if (plan) saveWeekPlan(currentWeekStart, plan, newLocks)
    },

    lockDay: (day) => {
      const newLocks = { ...get().locks }
      for (const slot of ALL_SLOTS) {
        for (const comp of ALL_LOCKABLE) {
          newLocks[`${day}-${slot}-${comp}`] = true
        }
      }
      set({ locks: newLocks })
      const { plan, currentWeekStart } = get()
      if (plan) saveWeekPlan(currentWeekStart, plan, newLocks)
    },

    unlockDay: (day) => {
      const newLocks = { ...get().locks }
      for (const slot of ALL_SLOTS) {
        for (const comp of ALL_LOCKABLE) {
          newLocks[`${day}-${slot}-${comp}`] = false
        }
      }
      set({ locks: newLocks })
      const { plan, currentWeekStart } = get()
      if (plan) saveWeekPlan(currentWeekStart, plan, newLocks)
    },

    swapComponent: (day, slot, componentType, componentId) => {
      const { plan, locks, currentWeekStart } = get()
      if (!plan) return
      const slotIndex = plan.slots.findIndex(s => s.day === day && s.meal_slot === slot)
      if (slotIndex === -1) return
      const updatedSlots = [...plan.slots]
      const updatedSlot = { ...updatedSlots[slotIndex] }
      if (componentType === 'base') updatedSlot.base_id = componentId
      else if (componentType === 'curry') updatedSlot.curry_id = componentId
      else if (componentType === 'subzi') updatedSlot.subzi_id = componentId
      else if (componentType === 'extras') {
        // For extras swap, componentId is added to the array (replacing is handled by MealPickerSheet)
        updatedSlot.extra_ids = [componentId]
      }
      updatedSlots[slotIndex] = updatedSlot
      const newPlan = { slots: updatedSlots }
      set({ plan: newPlan, paired: get().paired.filter(p => !(p.day === day && p.meal === slot)) })
      saveWeekPlan(currentWeekStart, newPlan, locks)
      void replanMeal(day, slot, componentType, componentId)
    },

    regenerate: async () => {
      const { locks, plan, currentWeekStart } = get()
      if (!plan) return
      set({ isGenerating: true, problemsDismissed: false })
      try {
        // Locked parts of the current plan are pinned: the planner keeps them and plans around them.
        const input = await loadPlanningInput()
        const outcome = await generatePlan({ pins: legacyPinsFromLocks(plan, locks, input) })
        applyOutcome(toLegacyOutcome(outcome, legacyPartIds(input.parts)), currentWeekStart)
      } catch {
        set({ isGenerating: false })
      }
    },

    generateFresh: async () => {
      const currentWeekStart = get().currentWeekStart
      set({ isGenerating: true, problemsDismissed: false })
      try {
        const outcome = await generatePlan()
        applyOutcome(toLegacyOutcome(outcome, await storedLegacyParts()), currentWeekStart)
      } catch {
        set({ isGenerating: false })
      }
    },

    dismissProblems: () => set({ problemsDismissed: true }),

    navigateToWeek: async (weekStart: string) => {
      const thisWeek = getISOWeekStart(new Date())
      const isReadOnly = weekStart < thisWeek

      if (weekStart === thisWeek) {
        // Load from active_plan for fast current-week hydration (D-09)
        const record = await getActivePlan()
        const plan = record?.plan ?? null
        set({
          plan,
          locks: record?.locks ?? {},
          currentWeekStart: weekStart,
          isReadOnly: false,
          problems: [],
          ruleIssues: [],
          paired: [],
          stoppedEarly: false,
          problemsDismissed: false,
        })
        await loadPaired(plan, weekStart)
      } else {
        // Load from saved_plans for past/future weeks
        const saved = await getWeekPlan(weekStart)
        const plan = saved?.slots ?? null
        set({
          plan,
          locks: saved?.locks ?? {},
          currentWeekStart: weekStart,
          isReadOnly,
          problems: [],
          ruleIssues: [],
          paired: [],
          stoppedEarly: false,
          problemsDismissed: false,
        })
        await loadPaired(plan, weekStart)
      }
    },
    exportPlan: async (componentNames) => {
      const { plan, currentWeekStart } = get()
      if (!plan) return
      set({ isExporting: true, exportError: null })
      try {
        const weekLabel = `Week of ${formatWeekLabel(currentWeekStart)}`

        // Build serialized slots with resolved component names
        const slots = plan.slots.map(s => {
          const parts: string[] = []
          const baseName = componentNames[s.base_id]
          if (baseName) parts.push(baseName)
          if (s.curry_id !== undefined) {
            const curryName = componentNames[s.curry_id]
            if (curryName) parts.push(curryName)
          }
          if (s.subzi_id !== undefined) {
            const subziName = componentNames[s.subzi_id]
            if (subziName) parts.push(subziName)
          }
          for (const eid of s.extra_ids) {
            const extraName = componentNames[eid]
            if (extraName) parts.push(extraName)
          }
          return {
            day: s.day,
            meal_slot: s.meal_slot,
            text: parts.length > 0 ? parts.join(', ') : '—',
          }
        })

        const payload: ExportPlanPayload = { slots, weekLabel }

        const response = await fetch('/api/export-plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        if (!response.ok) throw new Error('Export failed')
        const blob = await response.blob()

        const weekSlug = currentWeekStart
        const filename = `meal-plan-${weekSlug}.png`

        // Try Web Share API on mobile first
        const file = new File([blob], filename, { type: 'image/png' })
        if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], title: 'Meal Plan' })
        } else {
          // Desktop / fallback: trigger download
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = filename
          a.click()
          URL.revokeObjectURL(url)
        }
        set({ isExporting: false })
      } catch {
        set({ isExporting: false, exportError: 'Export failed. Try again.' })
      }
    },
  }
})

// Re-export addWeeks for use in WeekNavigator (imported from week-utils directly is fine too)
export { addWeeks }
