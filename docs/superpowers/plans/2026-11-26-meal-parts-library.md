# Meal Parts Stage 4: Library UI and Plans Stored by Part — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The user can add, rename, reorder and delete parts, edit each part's categories and the tag groups, and put a
dish in any part. Plans and locks are stored by part and by dish, so a dish in a new part (e.g. Dessert) is planned, saved,
shown, locked and swapped like any other.

**Architecture:**
- Storage moves forward from Stage 5, as the user decided on 2026-11-26.
  - A stored meal is a part slot (`{ day, meal_slot, parts: Record<partId, dishId[]> }`), and locks are dish ids per meal.
  - A Dexie v25 upgrade converts saved weeks, the current plan and its locks.
  - Converters and `legacySlotCaps` leave the app paths. They stay only for upgrades and the rule-case harness.
- `part_id`, `category_id` and `tags` become the source of truth for a dish.
  - The old fields are derived from them (`legacyFields`), for code not yet converted.
  - A dish in a part with no `legacy` carries no `componentType`.
- New services edit parts, categories and tag groups. When parts change, each never-edited stock default is rewritten in
  the same transaction.
- The Library page gets one tab per part, plus three managers: Parts, Categories and Tag groups. The dish form picks a
  part, a category of that part, and a value from each tag group.

**Tech Stack:** TypeScript, React (Next.js — read `node_modules/next/dist/docs/` before writing UI, per AGENTS.md), Dexie,
Zustand, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-16-user-defined-meal-parts-design.md`. Handoff:
`docs/superpowers/handoff-2026-11-26-meal-parts.md`. Previous plan: `docs/superpowers/plans/2026-11-24-meal-parts-rules-b.md`.

## Decisions the user made (2026-11-26)

- **Storage comes forward into Stage 4.** Plans are stored by part and locks by dish, with a Dexie upgrade, so new parts
  are fully usable now.
- **The four converted parts and the four converted tag groups cannot be deleted** until Stage 5 removes the converters.
  Their delete button is disabled with a reason. Parts and groups the user made can be deleted when empty.

## Calls I made

- **Locks are dish ids per meal:** `DishLocks = Partial<Record<MealKey, number[]>>`.
  - An empty part can no longer be locked. The upgrade drops a lock on an empty curry or subzi.
  - A locked extras list becomes one lock per extra.
  - In the meal being re-planned, a locked empty curry used to stay empty. It is now free.
- **A part with any locked dish is pinned to exactly its locked dishes.** This is what planner `PartPins` mean today.
  - Unlocked dishes of that part are dropped and the planner adds none.
  - When every dish is locked, this is identical to today's whole-list extras lock.
  - "At least these dishes" pins would need a planner change that moves weeks, so they wait.
- **A lock follows its dish.** At pin time each locked dish is pinned in its current part (`dish.part_id`), not the part it
  was stored under.
  - A lock is dropped if its dish was deleted.
  - It is also dropped if it would put a second dish in the first part.
  - The board says "N locks no longer fit and were removed" once, after the load that dropped them.
- **Old dish fields are derived, never read for decisions in converted code.** The `legacyFields(dish, parts, categories,
  tagGroups)` rules:
  - `componentType` is the part's `legacy`; it is absent for a part without one.
  - `base_category_id`, `extra_category_id` and `curry_category` come from `category_id` when the category's part is base,
    extra or curry.
  - The four tag arrays come from the converted groups, by value id. Value id k (1-based) maps to the k-th entry of the
    old list, and ids beyond the list are dropped.
  - `base_type` and `extra_category` are filled as today.
- **Categories of a part without `legacy` have no `kind`.** `CategoryRecord.kind` becomes optional. A category of a
  converted part keeps the kind of its part (base, extra, curry).
- **Deleting a part the user made** is allowed only when no dish is in it. It also deletes the part's categories. Rules
  that name the part or those categories are then skipped and named, as today. Never-edited defaults are rewritten
  without it.
- **Deleting a tag value or group** removes it from every dish's `tags`. Rules that name it are skipped and named:
  `missingReferences` learns `tags` leaves ("refers to tag #5:2, which no longer exists"). Values of converted groups can
  be deleted; their groups cannot.
- **Meals and days (owned "allowed meals")** are offered for dishes of the first part, as they are for bases today.
- **`legacySlotCaps` and `appSingleParts` are removed** once storage holds part slots (Task 4). A converted library still
  has its two stored cap rules, so it behaves as before. Two more items from Stage 5 come forward with this:
  - the rule case "delete the curry cap, get two curries";
  - a restore path for cap rules: Restore defaults re-adds "At most one X per meal" for a converted Curry or Subzi part
    that has no cap rule.
- **The saved-meals table (`meals`, `src/types/meal.ts`) stays in its old shape.** It is a separate feature, and Stage 5
  owns it.
- **The rule-case harness keeps legacy-shaped weeks and pins** (`LegacyPlanSlot`, `LegacyPins`), converted by
  `src/services/legacy-slots.ts`. Migrating ~100 cases is mechanical and belongs to Stage 5's removal of the converters.

## Global Constraints

- **Weeks do not change on a converted library.** `src/rule-cases/repair.snapshot.test.ts` and its snapshot file stay
  untouched. `npm run rule-cases` passes with no existing expectation edited (109 cases at #14; new ones are added).
- **Speed.** Generating a week is at most 10% slower than `main` (seeded library, seeds 1–8, median of 5).
- **CLAUDE.md applies:**
  - Never save what the user did not change. Every part, category, tag and dish form keeps a baseline, and a save with
    no edits writes nothing.
  - Test both load orders under `LibraryLookupProvider`.
  - Every edge case becomes a rule case.
  - Each Dexie version gets a test in `src/db/rule-migration.test.ts`.
  - Commit style: `type(scope): …`, with scopes `db`, `library`, `plan`, `picker`, `rules`, `links`, `assistant`,
    `rule-cases`, `planner`.
- **Strength and level words** come only from `STRENGTH_WORDS` and `LEVELS` (`src/rules/levels.ts`).
- **No new code names a part** ("curry", "subzi", "base", "extra") outside conversion, seed, `src/rules/legacy-parts.ts`,
  `src/db/parts*.ts`, `src/services/legacy-slots.ts` and the rule-case harness. Converted parts are found by `legacy`,
  never by name.
- **Environment.** Run Node as `PATH=$HOME/.nvm/versions/node/v25.0.0/bin:$PATH`. Rerun a timed-out test file on its own
  before treating the failure as real.
- **A task is done** when `npm test`, `npx tsc --noEmit` and `npm run lint` pass. Tasks 2, 3, 4, 7 and 12 also need
  `npm run rule-cases`.

## Review Focus

1. **Reordering so that a part holding two locked dishes becomes first.** The second lock is dropped and named once, and
   generation does not throw (Task 4 test).
2. **A past week holding a dish of a part that was later deleted.** The week shows the dish under "Other" and does not
   crash (Task 5 test).
3. **Renaming a converted part, then restarting.** No duplicate part is created, and planning, the assistant and
   `addCategory` still work (Task 7 test: rename Curry to Gravy, reopen the db, count parts).
4. **Opening the dish form before the library has loaded, then saving without edits.** `part_id`, `category_id` and
   `tags` are unchanged. A wrong first value (no parts yet) cannot move the dish to another part (Task 11 test).
5. **Toggling `varied` on a part whose variety default the user edited.** The edited rule is left alone, and only
   never-edited defaults are rewritten (Task 7 test).

---

### Task 1: Dexie v25 — plans by part, locks by dish, every dish has a part

**Files:**
- Modify: `src/types/plan.ts`, `src/db/client.ts` (records, v25), `src/services/legacy-slots.ts` (types),
  `src/db/dedupe.ts` (types), `src/rule-cases/types.ts`, `src/rule-cases/expect.ts`, `src/planner/test-utils.ts` (types
  only)
- Create: `src/db/plan-upgrade.ts`
- Test: `src/db/rule-migration.test.ts`, `src/db/plan-upgrade.test.ts`

**Interfaces:**
- Produces:
  - `src/types/plan.ts`:
    - `type MealKey = \`${DayOfWeek}-${MealSlot}\``
    - `interface PlanSlot { day: DayOfWeek; meal_slot: MealSlot; parts: Record<number, number[]> }`
    - `interface WeeklyPlan { slots: PlanSlot[] }`
    - `type DishLocks = Partial<Record<MealKey, number[]>>`
    - `interface LegacyPlanSlot { day; meal_slot; base_id: number; curry_id?: number; subzi_id?: number; extra_ids: number[] }`
      (the old shape, for upgrades and the rule-case harness)
  - `SavedPlanRecord.locks` and `ActivePlanRecord.locks` become `DishLocks`.
  - The `components` store adds the index `part_id`.
  - `src/db/plan-upgrade.ts` exports:
    - `upgradeSlot(s: LegacyPlanSlot, legacy: LegacyParts): PlanSlot`. Every converted part key is present, `[]` when
      empty, as `fromLegacySlot` does today.
    - `upgradeLocks(old: Record<string, boolean>, slots: readonly LegacyPlanSlot[]): DishLocks`.
  - `fromLegacySlot`/`toLegacySlot` keep their behaviour and take or return `LegacyPlanSlot`.

- [ ] **Step 1: Write failing tests for `upgradeLocks`.** In `plan-upgrade.test.ts`:
  - `{ 'monday-lunch-base': true, 'monday-lunch-curry': true, 'monday-lunch-extras': true }` over a slot with base 1,
    curry 7 and extras [20, 21] gives `{ 'monday-lunch': [1, 7, 20, 21] }`.
  - A locked curry on a meal with no curry is dropped.
  - `false` entries are ignored.
  - A key whose meal has no slot is dropped.
- [ ] **Step 2: Write the failing v25 test.** In `rule-migration.test.ts`, add `V24_STORES = V23_STORES` and open v24 with
  realistic rows. Expect, after `db.open()`:
  - `active_plan.plan.slots[i].parts` keyed by the converted part ids;
  - `locks` as `DishLocks`;
  - every `saved_plans` row converted (the data is at `.slots.slots`);
  - a dish with no `part_id` given `part_id`, `category_id` and `tags` by `convertDish`.

  The realistic rows are four parts, categories, a curry with no `part_id`, an `active_plan` with role locks, and two
  `saved_plans` rows. Also test that a never-seeded database (no parts) with no plans opens unchanged.
- [ ] **Step 3: Run both test files and confirm they fail.**
  `npx vitest run src/db/plan-upgrade.test.ts src/db/rule-migration.test.ts`
- [ ] **Step 4: Implement the types, `plan-upgrade.ts` and `db.version(25)`.**
  - Upgrade order: find the parts by `legacy` (return early if any is missing), fill the dishes' derived fields, then
    convert the plans and locks.
  - Retype `remapSlots`, the rule-case types and `test-utils` to `LegacyPlanSlot`.
  - Every other compile error belongs to Tasks 3–6. Until those land, the app services keep compiling by converting at
    their edge with `upgradeSlot`/`toLegacySlot` (one line each). Tasks 3–6 remove those lines.
- [ ] **Step 5: Run the tests, typecheck and lint until all pass.** `npm test`, `npx tsc --noEmit`, `npm run lint`.
- [ ] **Step 6: Commit.** `feat(db): plans are stored by part and locks by dish`

### Task 2: A dish's part, category and tags are its source of truth

**Files:**
- Modify: `src/types/component.ts` (`componentType?`), `src/types/category.ts` (`kind?`), `src/db/parts.ts`,
  `src/services/parts-db.ts`, `src/services/food-db.ts` (`saveComponent`, `addComponent`, `updateComponent`,
  `getComponentsByPart`), `src/services/category-db.ts` (`addCategory`), `src/components/library/LibraryLookup.tsx`
  (`dishPart`, `ownerPartOf`, `tagGroups`)
- Test: `src/db/parts.test.ts`, `src/services/food-db.test.ts`, `src/services/category-db.test.ts`,
  `src/components/library/LibraryLookup.test.tsx`

**Interfaces:**
- Produces:
  - `legacyFields(dish: Pick<ComponentRecord, 'part_id'|'category_id'|'tags'>, ctx: { parts: PartRecord[]; categories:
    CategoryRecord[]; tagGroups: TagGroupRecord[] }): Partial<ComponentRecord>` in `src/db/parts.ts`. It derives by the
    rules in "Calls I made". It is pure, and it is the inverse of `convertDish` on converted data.
  - `derivedChanges(dish)` in `parts-db.ts` now derives the old fields from the new ones. Where the stored values differ,
    it returns `componentType`, the three category fields, the four tag arrays, `base_type` and `extra_category`.
    `changesDerivationSources` becomes "part_id, category_id or tags changed".
  - `saveComponent` keeps its signature. The record it is given carries `part_id`, `category_id` and `tags`. A record
    with only old fields (an old caller) is first converted with `convertDish`, as today.
  - `getComponentsByPart(partId: number): Promise<ComponentRecord[]>` (indexed on `part_id`) replaces
    `getComponentsByType` everywhere outside tests.
  - `addCategory({ part_id, name }): Promise<number>` sets `kind` from the part's `legacy` (base, extra, curry, or absent).
  - `LibraryLookup` adds `tagGroups: TagGroupRecord[]`, and `loaded` now waits for it too.

- [ ] **Step 1: Write the failing tests.**
  - `legacyFields` round-trips `convertDish` over every dish of `src/db/seed-data.ts`, converted.
  - A dish in a part with no `legacy` gets no `componentType` and empty tag arrays.
  - A value id beyond a converted list is dropped.
  - `saveComponent` of a dish moved from the Curry part to a new "Dessert" part stores `part_id` = Dessert and
    `componentType` absent.
  - `addCategory({ part_id: dessert })` stores no `kind`.
  - A save that changes only the name writes no derived field (spy on `db.components.update`, or compare the stored row).
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.** Make `componentType` optional, then fix each compile error by reading `part_id` through
  `dishPart`/`withPart`. `src/planner/matcher.ts`'s old fields read `undefined` and never match. That is correct, because
  v24 already rewrote stored rules to `part`.
- [ ] **Step 4: Run all checks and `npm run rule-cases`.** Weeks must be unchanged.
- [ ] **Step 5: Commit.** `feat(library): a dish's part, category and tags decide its old fields`

### Task 3: Plan generation, pins and comparison over part slots

**Files:**
- Modify: `src/services/plan-generation.ts`, `src/services/pins.ts`, `src/services/plan-db.ts`,
  `src/services/compare-rules.ts`, `src/assistant/compare.ts`, `src/services/planning.ts`
- Test: `src/services/pins.test.ts`, `src/services/plan-generation.test.ts`, `src/services/compare-rules.test.ts`

**Interfaces:**
- Consumes: `PlanSlot`, `DishLocks`, `MealKey` (Task 1).
- Produces:
  - `PlanningOptions.pins?: WeekPartPins`; `PlanningOutcome.plan: WeeklyPlan` (part slots).
  - `stateOf(plan)` reads part slots directly. Part keys not in the model are ignored.
  - `pinsFromLocks(plan: WeeklyPlan, locks: DishLocks, dishes: readonly Pick<ComponentRecord,'id'|'part_id'>[], parts:
    readonly { id: number }[]): { pins: WeekPartPins; dropped: number }`. Each locked dish is grouped by its current
    part. A lock is dropped when its dish is gone, or when it would be the second dish in the first part (the one listed
    first stays).
  - `type MealPick = { part: number; id: number; replacing?: number }`. Without `replacing`, the dish is added to the part.
  - `pinsForMeal(plan, locks, dishes, parts, key: MealKey, pick?: MealPick): WeekPartPins`. Other meals are pinned
    exactly as stored, every part. In the target meal the first part is pinned, locked dishes are pinned by part, and
    the pick sets its part.
  - `settleMeal(picked: PlanSlot, pick: MealPick, found: PlanSlot, paired: PairedSide[]): PlanSlot`. It is today's rule
    over parts: the pick keeps the dishes it brought, in any part.
  - `slotConflicts(input, plan, day, meal, part: number, candidates: number[], replacing?: number)`.
  - `pinnedRole` becomes `pinnedPart`: true when the pins hold the paired dish's part.
  - `pairedSides`, `missingDishIds`, `explainPlan` and `diffPlans` read every part of a slot.
  - The edge converters from Task 1 in these files are removed. `legacySlotCaps` stays added until Task 4.

- [ ] **Step 1: Write the failing tests.**
  - `pinsFromLocks` pins a locked Dessert dish in the Dessert part.
  - A lock on a dish that moved from Extras to a new Side part is pinned in Side.
  - Two locked dishes that both now sit in the first part keep one, with `dropped: 1`.
  - `pinsForMeal` pins every other meal exactly, including empty parts.
  - `planFromData` on a library with a Dessert part and the rule "Dinner has a Dessert" (Always) returns slots whose
    Dessert part holds a dish.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.** Convert the pins tests that exist to the new shape. Keep their meaning, and change only the
  expected values that are pin and slot shapes.
- [ ] **Step 4: Run all checks and `npm run rule-cases`.** Weeks must be unchanged.
- [ ] **Step 5: Commit.** `feat(plan): plans, pins and comparisons work over every part`

### Task 4: The app drops the one-curry storage caps

**Files:**
- Modify: `src/services/plan-generation.ts`, `src/rule-cases/run.ts`, `src/services/legacy-slots.ts` (delete
  `legacySlotCaps`), `src/rules/legacy-parts.ts` (delete `appSingleParts`), `src/rules/link-warnings.ts`,
  `src/assistant/prompt.ts:53`, `src/services/food-db.ts` (`restoreDefaultRules`)
- Modify: `src/rule-cases/cases/pairings.ts` (new case)
- Test: `src/rules/link-warnings.test.ts`, `src/services/food-db.test.ts`

**Interfaces:**
- Produces:
  - `singleParts` in `link-warnings.ts` = `cappedParts` minus the first part.
  - The prompt's capped-part text reads the capped parts live.
  - `restoreDefaultRules()` also re-adds `capRules(parts)` entries for any converted Curry or Subzi part that no enabled
    hard per-meal cap of 1 covers. It returns the total number added.

- [ ] **Step 1: Write the failing rule case.**
  - id `deleting-the-curry-cap-allows-two-curries`; `without: ['cap:curry']`.
  - Rice has Always comes-with links to Sambar and to Dal.
  - Expect every meal with Rice to hold both curries, and no hard problems.
  - Its `why` names the change: the app held one curry per meal through storage, whatever the rules said.
- [ ] **Step 2: Write the failing unit tests.**
  - A link warning no longer blocks two Always curries when the cap rule is deleted.
  - `restoreDefaultRules` re-adds a deleted curry cap and leaves an existing one alone.
- [ ] **Step 3: Run them and confirm they fail.** `npm run rule-cases` shows the new case failing.
- [ ] **Step 4: Implement, then run all checks and `npm run rule-cases`.** Every existing case passes unchanged. If any
  existing expectation would need an edit, stop and report it.
- [ ] **Step 5: Commit.** `feat(planner): a meal holds two curries when the user removes the curry cap`

### Task 5: The plan board, picker and export show parts and lock dishes

**Files:**
- Modify: `src/stores/plan-store.ts`, `src/components/plan/{PlanBoard,MealCell,PlanComponentRow,DayColumnHeader,MealPickerSheet}.tsx`,
  `src/components/assistant/{AssistantPanel,ComparisonView}.tsx`, `src/components/library/links/LinkPreview.tsx`
- Test: the matching `*.test.tsx` files and `src/stores/plan-store.test.ts`

**Interfaces:**
- Consumes: Task 3's `pinsFromLocks`, `pinsForMeal`, `MealPick` and `slotConflicts`; `getComponentsByPart` (Task 2).
- Produces:
  - Store:
    - `locks: DishLocks`
    - `setLock(key: MealKey, dishId: number, locked: boolean)`
    - `lockDay(day)` and `unlockDay(day)` lock every dish of the day
    - `swapDish(key: MealKey, part: number, dishId: number, replacing?: number)` replaces `swapComponent`
    - `droppedLocks: number`, set after a load or generation whose `pinsFromLocks` dropped some, and cleared by
      `dismissDroppedLocks()`
  - Board:
    - `MealCell` renders one row per current part, in part order, labelled with the part name.
    - Each dish has its own lock and swap.
    - Each part row has an "Add" button that opens the picker with no `replacing`.
    - Dishes under a stored part key that no longer exists are shown in a final "Other" row, with no lock, swap or add.
    - Empty parts show "—".
  - The picker's candidates are `getComponentsByPart(part)`, its title is the part name, and its badges read tags by
    group from the lookup.
  - Export text lists a meal's dishes in part order, then Other.
  - `ComparisonView.slotText` lists every part's dishes.

- [ ] **Step 1: Write the failing tests.**
  - `MealCell` with parts Base, Curry, Subzi, Extras, Dessert shows five labelled rows.
  - A meal with two Extras shows two lock toggles in that row.
  - Locking one extra stores `{ 'monday-lunch': [extraId] }`.
  - A stored part key that is missing from the parts list renders under "Other".
  - "Add" on Dessert opens the picker with Dessert dishes only.
  - `exportPlan` text orders the dishes by part.
  - The store shows the dropped-locks notice once, then clears it.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.** Delete `LockableComponent`, `LockKey`, `ALL_LOCKABLE`, `COMPONENT_LABELS` and
  `COMPONENT_TYPE_MAP`. Remove the Task 1 edge converters left in these files.
- [ ] **Step 4: Run all checks.** Also start the app (skill `run`) and check that generating, locking a dish, swapping
  and adding a dish work in the browser.
- [ ] **Step 5: Commit.** `feat(plan): the board shows every part, and each dish locks and swaps on its own`

### Task 6: The assistant reads part slots and drafts dishes by part

**Files:**
- Modify: `src/assistant/{tools,retrieve,types,prompt}.ts`, `src/components/assistant/DraftSheets.tsx`
- Test: `src/assistant/tools.test.ts`, `src/assistant/retrieve.test.ts`

**Interfaces:**
- Produces:
  - Plan readers:
    - `slotDishes(slot, data)` returns `Record<partName, string[]>` in part order.
    - `planByDay`, `whyNot`, `knownOnly` and `pairedWith` read every part.
    - `PART_OF` is deleted.
  - `propose_dish` arguments: `{ name, part: string, category?: string, tags?: Record<groupName, string[]>, frequency?,
    links? }`.
    - Names are matched normalized against the part list, the part's categories and the tag groups.
    - A miss is an error that lists the valid names.
    - The duplicate check is by part and name.
    - The draft carries `part_id`, `category_id` and `tags`. The dish-draft effect no longer requires `componentType`.
  - `resolveCategory(partId: number, wanted, data)`.
  - Search results return `part: partName` instead of `type`.
  - The prompt's Papad→Sambar example stays as food words only. Nothing in it relies on part order: the tool picks the
    link direction.

- [ ] **Step 1: Write the failing tests.**
  - `propose_dish` with part "Dessert", category "Sweets" and tags `{ "Spice level": ["Mild"] }` on a Main/Side/Dessert
    library drafts the right ids.
  - An unknown part is refused, and the error lists the parts.
  - `slotDishes` of a meal with a Dessert part includes Dessert.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all checks.**
- [ ] **Step 5: Commit.** `feat(assistant): the assistant reads every part and drafts a dish into any part`

### Task 7: Parts service and stock defaults that follow the parts

**Files:**
- Create: `src/services/parts-edit.ts`
- Modify: `src/services/parts-db.ts` (re-exports, if that is the pattern), `src/rules/defaults.ts` (only if a helper is
  needed)
- Test: `src/services/parts-edit.test.ts`

**Interfaces:**
- Produces, all in one Dexie transaction each over `parts`, `rules`, `categories` and `components`:
  - `addPart(name: string): Promise<number>` appends the part last, with `varied: true`.
  - `renamePart(id, name)`.
  - `movePart(id, to: number)` rewrites positions to 0..n-1.
  - `setPartVaried(id, varied)`.
  - `deletePart(id)` rejects with `"<Name> is built in and can't be deleted yet"` when the part has `legacy`, and with
    `"Move or delete its N dishes first"` when it holds dishes. Otherwise it deletes the part and its categories.
  - Names are trimmed, non-empty and unique, case-insensitively. A rejection gives the reason.
  - `syncStockDefaults(before: PartRecord[], after: PartRecord[]): Promise<number>` (exported for tests).
    - For each stored rule with a `default_key` whose `spec` deep-equals `defaultRules(before)`'s spec for that key,
      write `defaultRules(after)`'s spec.
    - Nothing else is written. It returns the number rewritten.
    - Every edit above except rename calls it.

- [ ] **Step 1: Write the failing tests.**
  - `addPart('Dessert')` adds Dessert to never-edited `variety`, `spacing` and `sides-only-when-asked`.
  - An edited `variety` (a part removed by the user) is left alone.
  - `movePart` that makes Curry first takes Curry out of `sides-only-when-asked` and puts Base in.
  - `setPartVaried(extras, true)` adds Extras to never-edited variety.
  - `deletePart` refuses a converted part and a part with dishes, and deletes an empty user part and its categories.
  - Rename Curry to Gravy, close the db and reopen it: still four parts, and `legacyPartIds` resolves.
  - A duplicate name is refused.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all checks and `npm run rule-cases`.**
- [ ] **Step 5: Commit.** `feat(library): parts can be added, renamed, reordered and deleted, and stock defaults follow`

### Task 8: Tag groups and categories by part

**Files:**
- Create: `src/services/tag-groups-db.ts`
- Modify: `src/services/category-db.ts`, `src/rules/templates.ts` (`matcherRefs`), `src/rules/record.ts`
  (`missingReferences`), `src/rules/describe.ts` (`Names` gains tag names), `src/components/library/LibraryLookup.tsx`
  (`linkNames`)
- Test: `src/services/tag-groups-db.test.ts`, `src/services/category-db.test.ts`, `src/rules/describe.test.ts`,
  `src/rules/record.test.ts`

**Interfaces:**
- Produces:
  - `addTagGroup({ name, multiple }): Promise<number>`, `renameTagGroup(id, name)`, `setTagGroupMultiple(id, multiple)`
    and `deleteTagGroup(id)`. A converted group is refused with "built in and can't be deleted yet".
  - `addTagValue(groupId, name): Promise<number>` gives the value id max+1 within the group. Also
    `renameTagValue(groupId, valueId, name)` and `deleteTagValue(groupId, valueId)`.
  - Deleting a group or value removes it from every dish's `tags`, and touches only the dishes that hold it.
  - Turning `multiple` off is refused while some dish holds two values of the group: "N dishes have more than one
    <group>".
  - `getCategoriesByPart(partId)`, and `deleteCategory` as today.
  - `matcherRefs` reports `tags` leaves as `{ kind: 'tag', group, value }`. `missingReferences` names a missing one as
    "refers to tag #g:v, which no longer exists".
  - `describe` words a tags leaf as `"<Group> is <Value>"` for one value and `"<Group> is any of <A>, <B>"` for several.
    `Names` gains `tag(group: number, value: number): string | undefined`.

- [ ] **Step 1: Write the failing tests.**
  - Each service function, including the refusals.
  - Deleting value 2 of "Spice level" removes it from a dish that holds [1, 2], and leaves a dish that holds none of it
    unchanged.
  - A rule `is('tags', '5:2')` whose value is deleted is skipped with the message above.
  - Describe gives "Spice level is Hot".
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all checks and `npm run rule-cases`.**
- [ ] **Step 5: Commit.** `feat(library): tag groups and values can be edited, and rules naming a deleted one are named`

### Task 9: Library page by part, with Parts and Categories managers

**Files:**
- Modify: `src/components/library/{ComponentLibrary,ComponentTab,ComponentRow,CategoryManager}.tsx`
- Create: `src/components/library/PartsManager.tsx`
- Test: the matching `*.test.tsx` files

**Interfaces:**
- Consumes: Task 7 services and Task 8 category services.
- Produces:
  - `ComponentLibrary` has one tab per part, in part order and labelled with the part name. The `#dish-N` deep link opens
    the dish's part.
  - `ComponentTab({ partId, label, focusId })` lists `getComponentsByPart(partId)`. Its add form opens the dish form
    with `partId`. The meal filter shows on the first part's tab.
  - `PartsManager` is a dialog beside CategoryManager. Each part row has:
    - the name, edited in place, saved on blur or Enter only if changed;
    - up and down buttons;
    - a switch, "Keep this part varied across the week";
    - a delete button, disabled with the service's reason as its title.

    A final row adds a part. A refused edit shows the service message inline.
  - `CategoryManager` has one tab per part, listing that part's categories, with add, rename and delete as today. A
    part with no categories shows "No categories yet".
  - `ComponentRow` shows the category by `category_id` and the tags by group, from the lookup.

- [ ] **Step 1: Write the failing tests.**
  - With a Dessert part, the library shows a Dessert tab.
  - Moving Curry up in PartsManager reorders the tabs.
  - Built-in parts' delete buttons are disabled and give the reason.
  - Renaming a part to the same name writes nothing (spy on `renamePart`).
  - CategoryManager adds a category to Dessert.
  - Both load orders: open PartsManager before and after `loaded`, close without edits, and no service is called.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.** Follow the existing CategoryManager dialog patterns.
- [ ] **Step 4: Run all checks.** Check it in the browser with the `run` skill.
- [ ] **Step 5: Commit.** `feat(library): the library shows a tab per part, and parts and their categories are edited there`

### Task 10: Tag groups manager

**Files:**
- Create: `src/components/library/TagGroupsManager.tsx`
- Modify: `src/components/library/ComponentLibrary.tsx` (header button)
- Test: `src/components/library/TagGroupsManager.test.tsx`

**Interfaces:**
- Consumes: Task 8 tag-group services; `useLibraryLookup().tagGroups`.
- Produces a dialog with one section per group, holding:
  - the name;
  - a switch, "A dish can have several";
  - its values, each renamable and deletable;
  - an add-value row.

  A delete button on built-in groups is disabled with the service's reason. A delete that would touch dishes is confirmed
  first with `DeleteConfirmStrip` ("Remove from N dishes?").

- [ ] **Step 1: Write the failing tests.**
  - Create the group "Spice level" (single) with the values Mild and Hot.
  - Renaming a value to its current name writes nothing.
  - Deleting a value held by two dishes asks first.
  - The built-in groups can't be deleted.
  - Both load orders.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all checks.**
- [ ] **Step 5: Commit.** `feat(library): tag groups and their values are edited in the library`

### Task 11: The dish form picks part, category and tags

**Files:**
- Modify: `src/components/library/ComponentForm.tsx`, `src/components/library/links/LinkList.tsx` (owner part from
  `partId`), `src/components/assistant/DraftSheets.tsx`, `src/rules/owned.ts` (`ownedChanges` takes a part and reads
  "first part" instead of base)
- Test: `src/components/library/ComponentForm.test.tsx`, `LinkList.test.tsx`

**Interfaces:**
- Consumes: `legacyFields`/`saveComponent` (Task 2), `tagGroups` in the lookup (Task 2).
- Produces:
  - Props: `{ component?, partId: number, onSave, onDiscard, mode, draft?, draftLinks? }` (`componentType` is gone).
  - Edits follow CLAUDE.md, "edited value ?? stored value". `part`, `category` and `tags` are each `null` until touched.
    The save writes only the ones that differ from the stored dish.
  - Changing the part resets the category edit to "none", and keeps the tag edits.
  - The category select lists the part's categories, plus "None".
  - Each tag group, in order, is a select (single) or a set of checkboxes (multiple).
  - The meals and days settings show when the dish's part is the first part.
  - Links whose direction is wrong for the new part are shown at once as "Not planned: …", through `wrongWay`. This is
    LinkList's existing path, fed the edited part.

- [ ] **Step 1: Write the failing tests.**
  - Move a curry to Dessert: the stored `part_id` is Dessert, and its comes-with link to an Extra now reads
    "Not planned: …" if Dessert sits below Extras.
  - The category list follows the chosen part.
  - Spice level "Hot" is saved as `tags[g] = [hotId]`.
  - A save with no edits leaves `part_id`, `category_id` and `tags` as stored (deep-equal on the row).
  - Both load orders: open before the library loads, then save with no edits, and nothing moves.
  - Meals and days are hidden for a Dessert dish and shown for a Base dish.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.** Remove the Base Category, Extra Category and Curry Type selects and the four fixed tag
  controls.
- [ ] **Step 4: Run all checks.** Check it in the browser.
- [ ] **Step 5: Commit.** `feat(library): a dish chooses its part, category and tags, and can move to another part`

### Task 12: Rules match tag groups; Main/Side/Dessert acceptance

**Files:**
- Modify: `src/rules/conditions.ts`, `src/components/rules/editor/ConditionEditor.tsx`, `src/components/rules/presets.ts`
- Modify: `src/rule-cases/cases/comes-with.ts` (new cases, next to `MEAL_PARTS`; the dish count in `run.test.ts` only if
  `library.ts` gains dishes)
- Test: `src/rules/conditions.test.ts`, `ConditionEditor.test.tsx`, `presets.test.ts`

**Interfaces:**
- Produces:
  - `CONDITION_FIELDS` offers `part`, `id`, `category`, `tags` and `frequency`. The four old tag fields move to
    `OLD_CONDITION_FIELDS`, so stored rules still read.
  - The editor's `tags` leaf picks a group, then one or more values, and stores `{ field: 'tags', op: 'has' | 'hasAny',
    value: 'g:v' | ['g:v', …] }`.
  - Presets take the lookup's `tagGroups` and build `tags` leaves on the converted groups, found by `legacy`.

- [ ] **Step 1: Write the failing tests.**
  - The editor builds "Spice level is Hot", and a stored old `protein_tag` rule still opens and describes as before.
- [ ] **Step 2: Write the failing rule cases.**
  - `main-side-dessert-with-spice-level`. Library: Main, Side and Dessert parts, a "Spice level" group (Mild, Hot), and
    dishes from 900. Subject: "Dinner has a Dessert" (Always) and "Avoid Hot Sides at breakfast" (Strongly). Expect every
    dinner to hold one Dessert, no breakfast Side to be Hot, and no hard problems.
  - `two-links-bring-two-sides`. A Main with two Always "comes with" links to different Sides gets both.
- [ ] **Step 3: Run them and confirm they fail.** `npm run rule-cases`.
- [ ] **Step 4: Implement.** Then run all checks and `npm run rule-cases`.
- [ ] **Step 5: Commit.** `feat(rules): rules match any tag group, and a Main/Side/Dessert library plans`

### Task 13: Docs, speed and final checks

**Files:**
- Modify: `docs/architecture.md` (a new "Meal parts (Stage 4)" section: storage, locks, source of truth, part edits,
  stock defaults), `CLAUDE.md` (remove the `legacySlotCaps` vocabulary note, and say that locks are per dish)
- Create: `docs/superpowers/handoff-<date>-meal-parts.md` for Stage 5, covering what remains: rule-case harness on part
  slots, converters and old fields removed, saved-meals table, deletable converted parts and groups, the lock-nudge
  question.

- [ ] **Step 1: Measure speed.** Seeded library, seeds 1–8, median of 5, against `main`. Record both numbers in the
  ledger. Stop if it is more than 10% slower.
- [ ] **Step 2: Write the docs.**
- [ ] **Step 3: Run `npm test`, `npx tsc --noEmit`, `npm run lint` and `npm run rule-cases`.** Confirm the snapshot file
  is unchanged: `git diff main -- src/rule-cases/__snapshots__` is empty.
- [ ] **Step 4: Commit.** `docs(library): stage 4 — parts edited in the library, plans stored by part`
