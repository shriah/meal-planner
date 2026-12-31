'use client'
import { create } from 'zustand'
import type { DayOfWeek, DishLocks, MealKey, PlanSlot, WeeklyPlan } from '@/types/plan'
import { getISOWeekStart, addWeeks, formatWeekLabel } from '@/services/week-utils'
import { generatePlan, loadPlanningInput } from '@/services/planning'
import { explainPlan, pairedSides, type PlanningInput, type PlanningOutcome, type PlanProblem, type PairedSide } from '@/services/plan-generation'
import { keptChoices, keptLocks, mealPins, mealsAsPlanned, pinsAround, pinsForMeal, pinsFromLocks, settleMeal, type MealPick } from '@/services/pins'
import { laterMeals, leftoversOf, mealKey, settleLeftovers } from '@/services/leftovers'
import { getWeekPlan, saveWeekPlan } from '@/services/plan-db'
import { getParts } from '@/services/parts-db'
import { mealDishIds } from '@/services/meal-order'
import { singleParts, type RuleIssue } from '@/rules'
import { mealText, type ExportPlanPayload } from '@/services/export-schema'

interface PlanStore {
  plan: WeeklyPlan | null
  /** The locked dishes of each meal: a locked dish stays when the week is planned again. */
  locks: DishLocks
  /** What the last generated plan could not satisfy. */
  problems: PlanProblem[]
  /** Rules that were skipped during the last generation. */
  ruleIssues: RuleIssue[]
  /** Sides in the current plan that a pairing brought, with the base that brought them. */
  paired: PairedSide[]
  /** The last Generate or Regenerate hit the safety cap on search time. Not saved with the plan. */
  stoppedEarly: boolean
  /**
   * How many locks the last load or generation could not keep (a dish gone, or a second dish in the first part).
   * The board says so once: those locks are let go, and `dismissDroppedLocks` clears the count and saves the locks.
   */
  droppedLocks: number
  isGenerating: boolean
  hydrated: boolean
  problemsDismissed: boolean
  currentWeekStart: string
  isReadOnly: boolean
  isExporting: boolean
  exportError: string | null

  initFromDB: () => Promise<void>
  setLock: (key: MealKey, dishId: number, locked: boolean) => void
  /** Locks every dish of the day, in every part it is stored under. */
  lockDay: (day: DayOfWeek) => void
  unlockDay: (day: DayOfWeek) => void
  /** Puts a dish picked by hand into a part of a meal, in place of `replacing` or added to the part, and re-plans the meal. */
  swapDish: (key: MealKey, part: number, dishId: number, replacing?: number) => void
  /** Leaves a meal out of this week: it empties and its locks go. The other meals stay as they are. */
  skipMeal: (key: MealKey) => Promise<void>
  /** Plans a skipped meal after all, whether it was skipped by hand or by a rule. The other meals stay as they are. */
  planMeal: (key: MealKey) => Promise<void>
  /**
   * Plans a dish of meal `from` again at a later meal, as a leftover. It takes its place there as a dish picked by hand does.
   * Does nothing where `laterMeals` says it cannot go.
   */
  haveAgain: (from: MealKey, dishId: number, at: MealKey) => Promise<void>
  /** Takes a leftover out of a meal, with what it brought, and plans its place again. */
  removeLeftover: (key: MealKey, dishId: number) => Promise<void>
  regenerate: () => Promise<void>
  generateFresh: () => Promise<void>
  dismissProblems: () => void
  dismissDroppedLocks: () => void
  navigateToWeek: (weekStart: string) => Promise<void>
  exportPlan: (componentNames: Record<number, string>) => Promise<void>
}

export const usePlanStore = create<PlanStore>((set, get) => {
  /** Shows a generated week and saves it; a caller that leaves the page waits for the save. */
  async function applyOutcome(outcome: PlanningOutcome, weekStart: string, locks: DishLocks, droppedLocks: number): Promise<void> {
    set({ plan: outcome.plan, locks, droppedLocks, problems: outcome.problems, ruleIssues: outcome.ruleIssues, paired: outcome.paired, stoppedEarly: outcome.stoppedEarly, isGenerating: false })
    await saveWeekPlan(weekStart, outcome.plan, locks)
  }

  function saveLocks(locks: DishLocks) {
    set({ locks })
    const { plan, currentWeekStart } = get()
    if (plan) saveWeekPlan(currentWeekStart, plan, locks)
  }

  // A stored plan carries no pairings, so they are worked out from the rules as they are now (as the assistant does).
  // Its locks are read the same way: those that can no longer be kept are let go (not saved until the next change) and
  // counted, so the board says so once. A plan, week or lock change made meanwhile makes this stale.
  async function loadDerived(plan: WeeklyPlan | null, locks: DishLocks, weekStart: string) {
    if (!plan) return
    let paired: PairedSide[]
    let kept: { locks: DishLocks; dropped: number } | undefined
    try {
      const input = await loadPlanningInput()
      paired = pairedSides(input, plan)
      if (!get().isReadOnly) {
        const { dropped } = pinsFromLocks(plan, locks, input.library, input.parts)
        if (dropped) kept = { locks: keptLocks(plan, locks, input.library, input.parts), dropped }
      }
    } catch {
      return
    }
    const now = get()
    if (now.plan !== plan || now.currentWeekStart !== weekStart) return
    set({ paired })
    if (kept && now.locks === locks) set({ locks: kept.locks, droppedLocks: kept.dropped })
  }

  // A dish picked by hand re-plans its meal with the pick pinned, so the dishes it brings follow every rule. Other
  // meals and locked dishes stay. A pick in the first part frees the meal's other parts. Any other pick keeps them as
  // they were and adds only what the pick brings: a first pass finds what it brings, a second pins the meal as settled.
  async function replanMeal(key: MealKey, pick: MealPick) {
    const { plan, locks, currentWeekStart } = get()
    if (!plan) return
    const i = plan.slots.findIndex(s => mealKey(s) === key)
    // The meal as picked by hand: any later change to it (or a whole new plan) makes this re-plan stale.
    const picked = plan.slots[i]
    if (!picked) return
    let outcome: PlanningOutcome
    try {
      const input = await loadPlanningInput()
      // The swap already put the pick in its part.
      const stored = { meals: mealsAsPlanned(plan), leftovers: leftoversOf(plan) }
      let found = await generatePlan({ ...stored, pins: pinsForMeal(plan, locks, input.library, input.parts, key, pick) })
      if (pick.part !== input.parts[0]?.id) {
        const meal = found.plan.slots.find(s => mealKey(s) === key)
        const settled = meal ? settleMeal(picked, pick, meal, found.paired, singleParts(input.parts, input.rules), input.parts[0]?.id) : picked
        // The second pass holds the settled meal exactly, every part.
        const settledPlan = { slots: plan.slots.map((s, j) => (j === i ? settled : s)) }
        found = await generatePlan({ ...stored, pins: { ...pinsForMeal(settledPlan, locks, input.library, input.parts, key), [key]: mealPins(settled, input.parts) } })
      }
      outcome = found
    } catch {
      return
    }
    applyMeal(key, i, picked, outcome, currentWeekStart)
  }

  /** Puts the meal `outcome` planned into the current plan, unless the meal is no longer `was` or the plan or week changed meanwhile. */
  function applyMeal(key: MealKey, i: number, was: PlanSlot, outcome: PlanningOutcome, weekStart: string) {
    const planned = outcome.plan.slots.find(s => mealKey(s) === key)
    const now = get()
    if (!planned || !now.plan || now.isGenerating || now.plan.slots[i] !== was || now.currentWeekStart !== weekStart) return
    const slots = [...now.plan.slots]
    slots[i] = planned
    const plan = settleLeftovers({ slots })
    set({
      plan,
      problems: outcome.problems,
      ruleIssues: outcome.ruleIssues,
      paired: [...now.paired.filter(p => `${p.day}-${p.meal}` !== key), ...outcome.paired.filter(p => `${p.day}-${p.meal}` === key)],
    })
    saveWeekPlan(weekStart, plan, now.locks)
  }

  /** Changes one meal by hand: shows and saves the plan at once, with its leftovers settled. Returns the plan. */
  function changeMeal(changed: PlanSlot, locks: DishLocks): WeeklyPlan {
    const key = mealKey(changed)
    const plan = settleLeftovers({ slots: get().plan!.slots.map(s => (mealKey(s) === key ? changed : s)) })
    set({ plan, locks, paired: get().paired.filter(p => `${p.day}-${p.meal}` !== key) })
    saveWeekPlan(get().currentWeekStart, plan, locks)
    return plan
  }

  /** Works out the problems and pairings of a plan changed by hand without planning a meal. */
  async function judge(plan: WeeklyPlan): Promise<void> {
    try {
      const input = await loadPlanningInput()
      const judged = { problems: explainPlan(input, plan), paired: pairedSides(input, plan) }
      if (get().plan === plan) set(judged)
    } catch {
      return
    }
  }

  /** The locks with one meal's locks set to `ids` (none: the meal's entry is removed). */
  function withMealLocks(locks: DishLocks, key: MealKey, ids: number[]): DishLocks {
    const next = { ...locks }
    if (ids.length) next[key] = ids
    else delete next[key]
    return next
  }

  return {
    plan: null,
    locks: {},
    problems: [],
    ruleIssues: [],
    paired: [],
    stoppedEarly: false,
    droppedLocks: 0,
    isGenerating: false,
    hydrated: false,
    problemsDismissed: false,
    currentWeekStart: getISOWeekStart(new Date()),
    isReadOnly: false,
    isExporting: false,
    exportError: null,

    initFromDB: async () => {
      const currentWeekStart = getISOWeekStart(new Date())
      const record = await getWeekPlan(currentWeekStart)
      const plan = record?.slots ?? null
      const locks = record?.locks ?? {}
      set({
        plan,
        locks,
        droppedLocks: 0,
        hydrated: true,
        currentWeekStart,
        isReadOnly: false,
      })
      await loadDerived(plan, locks, currentWeekStart)
    },

    setLock: (key, dishId, locked) => {
      const mine = (get().locks[key] ?? []).filter(id => id !== dishId)
      saveLocks(withMealLocks(get().locks, key, locked ? [...mine, dishId] : mine))
    },

    lockDay: (day) => {
      let locks = get().locks
      for (const s of get().plan?.slots ?? []) {
        // A leftover stays without a lock, and has none to take off.
        if (s.day === day) locks = withMealLocks(locks, mealKey(s), [...new Set(mealDishIds(s, []))].filter(id => s.leftovers?.[id] === undefined))
      }
      saveLocks(locks)
    },

    unlockDay: (day) => {
      let locks = get().locks
      for (const s of get().plan?.slots ?? []) {
        if (s.day === day) locks = withMealLocks(locks, mealKey(s), [])
      }
      saveLocks(locks)
    },

    swapDish: (key, part, dishId, replacing) => {
      const { plan, locks } = get()
      const slot = plan?.slots.find(s => mealKey(s) === key)
      if (!slot || slot.skipped) return
      const held = slot.parts[part] ?? []
      const ids = replacing !== undefined && held.includes(replacing)
        ? held.map(id => (id === replacing ? dishId : id))
        : [...held, dishId]
      // A replaced dish is no longer in the meal, so its lock goes with it.
      const newLocks = replacing === undefined ? locks : withMealLocks(locks, key, (locks[key] ?? []).filter(id => id !== replacing))
      changeMeal({ ...slot, parts: { ...slot.parts, [part]: [...new Set(ids)] } }, newLocks)
      void replanMeal(key, { part, id: dishId, ...(replacing !== undefined && { replacing }) })
    },

    skipMeal: async (key) => {
      const { plan, locks, isReadOnly, isGenerating } = get()
      const slot = plan?.slots.find(s => mealKey(s) === key)
      if (!slot || isReadOnly || isGenerating) return
      const { day, meal_slot, parts } = slot
      const empty = Object.fromEntries(Object.keys(parts).map(part => [part, []]))
      const newPlan = changeMeal({ day, meal_slot, parts: empty, skipped: true }, withMealLocks(locks, key, []))
      set({ problems: get().problems.filter(p => `${p.day}-${p.meal}` !== key) })
      // The rest of the week may now miss something the meal gave it, or no longer hold too much.
      await judge(newPlan)
    },

    planMeal: async (key) => {
      const { plan, locks, currentWeekStart, isReadOnly, isGenerating } = get()
      if (!plan || isReadOnly || isGenerating) return
      const i = plan.slots.findIndex(s => mealKey(s) === key)
      const was = plan.slots[i]
      if (!was?.skipped) return
      try {
        const input = await loadPlanningInput()
        const outcome = await generatePlan({
          meals: { ...mealsAsPlanned(plan), [key]: 'plan' },
          leftovers: leftoversOf(plan),
          pins: pinsForMeal(plan, locks, input.library, input.parts, key),
        })
        applyMeal(key, i, was, outcome, currentWeekStart)
      } catch {
        return
      }
    },

    haveAgain: async (from, dishId, at) => {
      const { plan, isReadOnly, isGenerating } = get()
      if (!plan || isReadOnly || isGenerating) return
      let input: PlanningInput
      try {
        input = await loadPlanningInput()
      } catch {
        return
      }
      const now = get()
      if (now.plan !== plan || now.isGenerating) return
      const source = plan.slots.find(s => mealKey(s) === from)
      const slot = plan.slots.find(s => mealKey(s) === at)
      const part = input.library.find(d => d.id === dishId)?.part_id
      const { parts } = input
      if (!source || !slot || part === undefined || !parts.some(p => p.id === part) || !mealDishIds(source, parts).includes(dishId)) return
      const holdsOne = part === parts[0].id || singleParts(parts, input.rules).has(part)
      const target = laterMeals(plan, now.locks, from, dishId, part, holdsOne).find(m => m.key === at)
      if (!target || target.blocked) return
      const leftovers = { ...slot.leftovers, [dishId]: source.leftovers?.[dishId] ?? from }
      // Leftovers are kept without a lock.
      const locks = withMealLocks(now.locks, at, (now.locks[at] ?? []).filter(id => id !== dishId))
      if (target.planned) {
        await judge(changeMeal({ ...slot, leftovers }, locks))
        return
      }
      changeMeal({ ...slot, parts: { ...slot.parts, [part]: [...(holdsOne ? [] : (slot.parts[part] ?? [])), dishId] }, leftovers }, locks)
      await replanMeal(at, { part, id: dishId, ...(target.replaces !== undefined && { replacing: target.replaces }) })
    },

    removeLeftover: async (key, dishId) => {
      const { plan, locks, paired, currentWeekStart, isReadOnly, isGenerating } = get()
      const slot = plan?.slots.find(s => mealKey(s) === key)
      if (!plan || !slot || slot.leftovers?.[dishId] === undefined || isReadOnly || isGenerating) return
      // What only the leftover brought leaves with it, unless it is locked or a leftover itself.
      const mine = paired.filter(p => `${p.day}-${p.meal}` === key)
      const goes = (id: number): boolean => id === dishId || (
        !locks[key]?.includes(id) && slot.leftovers?.[id] === undefined
        && mine.some(p => p.component === id) && mine.every(p => p.component !== id || p.by === dishId))
      const parts = Object.fromEntries(Object.entries(slot.parts).map(([part, ids]) => [part, ids.filter(id => !goes(id))]))
      const newPlan = changeMeal({ ...slot, parts }, locks)
      const i = newPlan.slots.findIndex(s => mealKey(s) === key)
      try {
        const input = await loadPlanningInput()
        // Without its first dish the meal is planned as after a first dish picked by hand: only its locks and leftovers stay.
        const wasFirst = !!slot.parts[input.parts[0]?.id]?.includes(dishId)
        const outcome = await generatePlan({
          meals: mealsAsPlanned(newPlan),
          leftovers: leftoversOf(newPlan),
          pins: wasFirst ? pinsForMeal(newPlan, locks, input.library, input.parts, key) : pinsAround(newPlan, input.parts, key),
        })
        applyMeal(key, i, newPlan.slots[i], outcome, currentWeekStart)
      } catch {
        return
      }
    },

    regenerate: async () => {
      const { locks, plan, currentWeekStart } = get()
      if (!plan) return
      set({ isGenerating: true, problemsDismissed: false })
      try {
        // Locked dishes and leftovers of the current plan are pinned: the planner keeps them and plans around them.
        const input = await loadPlanningInput()
        const { dropped } = pinsFromLocks(plan, locks, input.library, input.parts)
        const outcome = await generatePlan(keptChoices(plan, locks, input.library, input.parts))
        // A lock changed meanwhile stays as the user left it.
        const now = get().locks
        await applyOutcome(outcome, currentWeekStart, now === locks ? keptLocks(plan, locks, input.library, input.parts) : now, dropped)
      } catch {
        set({ isGenerating: false })
      }
    },

    generateFresh: async () => {
      const currentWeekStart = get().currentWeekStart
      set({ isGenerating: true, problemsDismissed: false })
      try {
        const outcome = await generatePlan()
        await applyOutcome(outcome, currentWeekStart, {}, 0)
      } catch {
        set({ isGenerating: false })
      }
    },

    dismissProblems: () => set({ problemsDismissed: true }),

    // Dismissing accepts the locks let go on load, so they are saved and the board does not say so again.
    dismissDroppedLocks: () => {
      set({ droppedLocks: 0 })
      const { plan, locks, currentWeekStart, isReadOnly } = get()
      if (plan && !isReadOnly) saveWeekPlan(currentWeekStart, plan, locks)
    },

    navigateToWeek: async (weekStart: string) => {
      const thisWeek = getISOWeekStart(new Date())
      const isReadOnly = weekStart < thisWeek
      const saved = await getWeekPlan(weekStart)
      const plan = saved?.slots ?? null
      const locks = saved?.locks ?? {}
      set({
        plan,
        locks,
        currentWeekStart: weekStart,
        isReadOnly,
        problems: [],
        ruleIssues: [],
        paired: [],
        stoppedEarly: false,
        droppedLocks: 0,
        problemsDismissed: false,
      })
      await loadDerived(plan, locks, weekStart)
    },
    exportPlan: async (componentNames) => {
      const { plan, currentWeekStart } = get()
      if (!plan) return
      set({ isExporting: true, exportError: null })
      try {
        const weekLabel = `Week of ${formatWeekLabel(currentWeekStart)}`
        const parts = await getParts()

        // Each meal's dishes by name, part by part in meal order, then dishes of parts deleted since.
        const slots = plan.slots.map(s => {
          const names = mealDishIds(s, parts).flatMap(id => (componentNames[id] ? [`${componentNames[id]}${s.leftovers?.[id] ? ' (leftover)' : ''}`] : []))
          return {
            day: s.day,
            meal_slot: s.meal_slot,
            text: s.skipped ? 'Skipped' : mealText(names),
          }
        })

        const payload: ExportPlanPayload = { slots, weekLabel }

        const response = await fetch('/api/export-plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        if (!response.ok) {
          // The server says why in words made for the person ("Too many requests. ...").
          const { error } = (await response.json()) as { error: string }
          set({ isExporting: false, exportError: error })
          return
        }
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
      } catch (e) {
        // Closing the phone's share sheet is a choice, not a failure.
        const closed = e instanceof Error && e.name === 'AbortError'
        set({ isExporting: false, exportError: closed ? null : 'Export failed. Try again.' })
      }
    },
  }
})

// Re-export addWeeks for use in WeekNavigator (imported from week-utils directly is fine too)
export { addWeeks }
