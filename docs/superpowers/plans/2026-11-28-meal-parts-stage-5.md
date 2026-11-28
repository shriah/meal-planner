# Meal Parts Stage 5: Remove the Old Dish Shape — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nothing outside the one-time conversion and the seed names knows what a base, curry, subzi or extra is. A locked side pulls toward the base that brings it, and an avoided dish in an uncapped part is replaced.

**Architecture:**
- Tasks 1-3 are behaviour-preserving: the harness, the readers of old tag fields and the saved-meals table move to parts. Weeks do not change; `repair.snapshot.test.ts` must stay green.
- Task 4 is the only task that moves weeks (items 5 and 6 together). Its cases are written first, then the solver, then the snapshot is re-taken once.
- Tasks 5-6 delete the converters, the old dish fields and the delete refusal, each with an additive Dexie upgrade and a test.
- Tasks 7-8 finish the assistant and the acceptance test.

**Tech Stack:** TypeScript, Next.js (read `node_modules/next/dist/docs/` before any UI change, per AGENTS.md), Dexie, Zustand, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-28-meal-parts-stage-5-design.md` (extends `2026-11-16-user-defined-meal-parts-design.md`). Handoff: `docs/superpowers/handoff-2026-11-27-meal-parts.md`. Previous plan: `docs/superpowers/plans/2026-11-26-meal-parts-library.md`.

## Global Constraints

- Work is done when `npm test`, `npx tsc --noEmit` and `npm run lint` pass; Tasks 4 and later also need `npm run rule-cases`.
- System Node is broken: prefix commands with `PATH=$HOME/.nvm/versions/node/v25.0.0/bin:$PATH`.
- Weeks are unchanged until Task 4. Planner stays deterministic for a seed.
- Speed: at most 10% slower than `main` (seeded library, seeds 1-8, median of 5; measure as in the handoff). `main` is 93 ms at the end of Stage 4.
- Every edge case found becomes a rule case that fails first. Every rule case fails without its subject (`rule-cases.test.ts` enforces it).
- Bounds on the search are deliberate: a changed bound needs a test for both sides.
- Dexie upgrades are additive and each has a test in `src/db/rule-migration.test.ts` that opens the previous version with realistic rows. The current version is 25.
- Forms save only what the user changed; test both library load orders for any form or view reading `useLibraryLookup`.
- Strength words come from `STRENGTH_WORDS` in `src/rules/levels.ts`; invent no other wording.
- Commits: `type(scope): what now happens, in plain English`, ending with the attribution line from the session reminder.

## Review Focus

- A user whose library has a part deleted (a converted one) still opens the app and plans a week (Task 6 test).
- An old saved week or dish row from v24 or earlier still upgrades after the old fields are gone from the types (Tasks 5, 6 migration tests open v25 and earlier rows).
- A rule stored with an old match field (`componentType`, `curry_category`, a tag array) still loads and matches after Task 5 (Task 5 test over `rules-over-parts`).
- A locked side with no base that brings it leaves the base unchanged (Task 4 case: nothing to pull toward).
- A saved meal row with an extra pointing at a deleted dish upgrades without throwing (Task 3 test).

---

### Task 1: Rule-case harness on part slots

**Files:**
- Modify: `src/rule-cases/types.ts`, `run.ts`, `expect.ts`, `report.ts`, `run.test.ts`, `repair.test.ts`, `repair.snapshot.test.ts`, `measure-budget.test.ts`, `cases/*.ts` (59 cases)
- Delete later (Task 5): `src/services/legacy-slots.ts`

**Interfaces:**
- Produces: `CaseWeeks.parts: PartSlot[][]` for every case (the `weeks` field and `LegacyPlanSlot` go from the harness); `PlanCase.pins?: WeekPartPins`; expectation helpers in `expect.ts` read part slots by part id, with the converted library's parts named through a `lib.partId('Base' | 'Curry' | 'Subzi' | 'Extras')` lookup.

- [ ] **Step 1: Inventory.** Run `grep -rn "LegacyPlanSlot\|LegacyPins\|toLegacySlot\|\.weeks\b" src/rule-cases` and list each expectation helper in `expect.ts` that reads `base_id`, `curry_id`, `subzi_id` or `extra_ids`. Record the list in the ledger.
- [ ] **Step 2: Capture a baseline.** Run `npm run rule-cases` and save the status of every case (pass/known) to the scratchpad. The migration must reproduce it exactly, including the one `known` case.
- [ ] **Step 3: Change `CaseWeeks`, `PlanCase.pins` and `run.ts`** so a converted library is planned and read as part slots (drop `spill` only if no case depends on it; if one does, move it into the expectation that needs it). Add `CaseLibrary.partId(name)` for the converted library.
- [ ] **Step 4: Port the helpers in `expect.ts`**, then the 59 cases. Pins become `{ [partId]: dishIds }` through `lib.partId`; a held-empty curry or subzi is `[]`.
- [ ] **Step 5: Verify.** `npm run rule-cases` gives the same statuses as Step 2 (59 cases, 118 tests, 1 known); `repair.snapshot.test.ts` is unchanged and green; `npx vitest run src/rule-cases` passes.
- [ ] **Step 6: Commit** `refactor(rule-cases): cases plan and read weeks by part, with no legacy conversion`.

### Task 2: Tag readers move to `tags`

**Files:**
- Modify: `src/assistant/retrieve.ts:64`, `src/lib/filter-components.ts`, `src/components/plan/MealPickerSheet.tsx`, the Library tab filters (`ComponentTab.tsx` and its filter bar), `src/planner/test-utils.ts`
- Test: matching `*.test.ts(x)` files

**Interfaces:**
- Consumes: `ComponentRecord.tags: Record<tagGroupId, valueId[]>`, the lookup's `tagGroups`.
- Produces: `filterComponents(components, active: Record<tagGroupId, valueId[]>)` replacing the dietary/regional arguments; `retrieve` scores dishes from the value names in `tags`.

- [ ] **Step 1: Write failing tests** for `filterComponents` and `retrieve` on a dish that has `tags` and none of the four old arrays (a user-made Main with a "Spice level" value): the filter keeps it when its value is active; `retrieve` finds it by value name. Both fail today.
- [ ] **Step 2: Run them** and confirm the failure is the missing old fields, not a typo.
- [ ] **Step 3: Implement.** Active filters are per tag group id; the tab filter bar renders the groups from the lookup rather than the fixed dietary and regional lists. Remove `curry_category` from `retrieve`'s own-words list (its value lives in a category now).
- [ ] **Step 4: Verify** `npm test` and `npx tsc --noEmit`; weeks untouched (`repair.snapshot.test.ts` green).
- [ ] **Step 5: Commit** `refactor(library): the dish filters and the assistant's lookup read tags, not the old tag fields`.

### Task 3: Saved meals stored by part (Dexie v26)

**Files:**
- Modify: `src/types/meal.ts`, `src/db/client.ts` (version 26), `src/services/food-db.ts:144-180`, `src/services/food-db.test.ts`
- Test: `src/db/rule-migration.test.ts`

The saved-meals functions have no UI caller today (only `food-db.ts` and the schema); keep them, on the new shape.

**Interfaces:**
- Produces: `MealRecord = { id: number; name?: string; parts: Record<number, number[]>; created_at: string }`; `addMeal(meal: Omit<MealRecord, 'id'>): Promise<number>`; `getAllMeals(): Promise<MealRecord[]>`; `deleteMeal(id): Promise<void>`. `MealExtraRecord`, `getMealExtras` and the `meal_extras` table are removed from use; the table is dropped by setting its store to `null` in v26 after the rows are folded in.

- [ ] **Step 1: Write the upgrade test** in `rule-migration.test.ts`: open v25 with a meal (`base_id`, `curry_id`, `subzi_id`) and two `meal_extras` rows, one pointing at a deleted dish; open at v26 and expect `parts` keyed by the converted part ids (`legacy` lookup), the dangling extra dropped, a meal without a curry having no curry key, and `meal_extras` gone. Also: a second open changes nothing.
- [ ] **Step 2: Run it** and confirm it fails (no v26).
- [ ] **Step 3: Implement the v26 upgrade and the new service functions** in `food-db.ts` (`addMeal` is now one write, no transaction over two tables). Fix `food-db.test.ts` to the new shape.
- [ ] **Step 4: Verify** `npx vitest run src/db src/services/food-db.test.ts`, then `npm test`.
- [ ] **Step 5: Commit** `feat(db): saved meals are stored by part, and the extras table is folded in`.

### Task 4: A locked side pulls toward its base; an avoided dish in an uncapped part is replaced

Moves weeks. Do the cases and the solver here and re-take the snapshot once, at the end.

**Files:**
- Modify: `src/planner/scorer.ts:589` (`lockNudge`), `src/planner/solver.ts` (the search moves and the nudge at ~258-275), `src/rule-cases/cases/comes-with.ts`, `src/rule-cases/cases/locks.ts`, `src/rule-cases/repair.snapshot.test.ts` (re-take), `src/planner/solver.test.ts`
- Docs: `docs/architecture.md` (planner section)

**Interfaces:**
- Consumes: Task 1's part-slot harness.
- Produces: `lockNudge` extended so that a locked dish in a part after the first adds a pull toward first-part dishes whose link brings a locked dish (the nudge is search-only, never in the reported score); a replace move for a part with no cap rule that is bounded by `REPAIR_ROUNDS`.

- [ ] **Step 1: Write the lock case.** In `cases/locks.ts`: a library where Rice brings Papad (conditional on a curry the meal lacks) and Roti brings nothing; with Papad locked at breakfast, the case expects the first part to be Rice. It must fail on today's code (the base moves off Rice or stays arbitrary). Add a sibling case where no first-part dish brings the locked dish and expect the base unchanged.
- [ ] **Step 2: Remove `known` from `avoided-dish-in-an-uncapped-part-at-sometimes`** so it fails as a plain case.
- [ ] **Step 3: Run `npm run rule-cases`** and confirm exactly these cases fail.
- [ ] **Step 4: Implement the pull in `lockNudge`** (bring-by-locked-dish term, charged once per meal; a base that brings none adds nothing) and **the replace move** for uncapped parts: try swapping each held dish for a cheaper candidate in that part, accepted when the score improves. Keep the repair bound `REPAIR_ROUNDS`; add a test that stays under it and one that stops at it.
- [ ] **Step 5: Run `npm run rule-cases`** (all pass, none `known`) and `npx vitest run src/planner`.
- [ ] **Step 6: Re-take the weeks snapshot** with the repo's snapshot-update flag, then review the diff: only weeks with a locked side or an avoided dish in an uncapped part may change. Record the count of changed weeks in the ledger.
- [ ] **Step 7: Measure speed** against `main` (handoff command), interleaved; stay within 10%.
- [ ] **Step 8: Commit** `fix(planner): a locked side pulls toward the base that brings it, and an avoided dish in an uncapped part is replaced`.

### Task 5: Converters and old dish fields removed (Dexie v27)

**Files:**
- Delete: `src/services/legacy-slots.ts` (+ test), `LegacyPlanSlot`/`LegacyPins` in `src/types/plan.ts`, `src/rules/legacy-parts.ts` (`convertedPartIds`), `legacyFields` and `LEGACY_FIELDS` in `src/db/parts.ts`, `src/db/legacy-*.ts` consumers that only fed live paths (keep what an upgrade replays)
- Modify: `src/types/component.ts` (drop `componentType`, `base_category_id`, `extra_category_id`, `curry_category`, the four tag arrays, `base_type`, `extra_category`, the union members and `COMPONENT_TYPES`), `src/planner/types.ts`, `src/planner/matcher.ts`, `src/planner/test-utils.ts`, `src/rules/{record,conditions,describe,templates,link-warnings}.ts`, `src/components/rules/editor/ConditionEditor.tsx`, `src/components/library/LibraryLookup.tsx`, `src/assistant/prompt.ts`, `src/services/{parts-db,food-db}.ts`, `src/db/{client,rules-over-parts}.ts`
- Test: `src/db/rule-migration.test.ts`; 73 test files mention `componentType`, so expect a wide mechanical edit

**Interfaces:**
- Produces: `ComponentRecord = { id; name; part_id: number; category_id?: number | null; tags: Record<number, number[]>; frequency?; notes?; created_at }`. The v27 upgrade strips the removed fields from every dish row after `part_id`, `category_id` and `tags` are confirmed present (a dish missing `part_id` is converted first, as v25 did); it never overwrites those three.

- [ ] **Step 1: Write the v27 test.** Open v26 with realistic dishes carrying the old fields and a stored rule that matches on `componentType`, `curry_category` and a tag array; expect the dish rows to hold only the new fields, the rule's conditions to still match the same dishes (via `rules-over-parts`), and a second open to change nothing. Also open v24 and v25 databases and expect them to reach v27.
- [ ] **Step 2: Run it** and confirm it fails.
- [ ] **Step 3: Remove the types and consumers in small compiling steps** (type first, then run `npx tsc --noEmit` and fix by area: planner, rules, assistant, services, components, tests). Rule fields in stored rules go through the existing conversion; no live code reads them.
- [ ] **Step 4: Add the v27 upgrade** in `client.ts`.
- [ ] **Step 5: Check nothing live names a part.** `grep -rnw "legacy" src` should hit only conversion, seed and upgrade code (Task 8 turns this into a test).
- [ ] **Step 6: Verify** `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run rule-cases`, snapshot unchanged.
- [ ] **Step 7: Commit** `refactor(db): dishes keep only part, category and tags, and the converters are removed`. (Split by area into several commits if the diff is large.)

### Task 6: Converted parts and tag groups can be deleted

**Files:**
- Modify: `src/services/parts-edit.ts` (`deleteRefusal`), `src/services/tag-groups-db.ts` (`deleteRefusal`), `src/db/parts.ts` (`legacyPartIds`, `ensurePartsAndTagGroups`), the Parts and Tag groups managers (disabled-delete reasons)
- Test: matching tests plus an app-start test

**Interfaces:**
- Produces: the delete rules for a converted part are the same as for a user-made one (empty only; categories go with it); `ensurePartsAndTagGroups` creates the converted parts and groups only for a database that has none, and never recreates a deleted one.

- [ ] **Step 1: Write failing tests:** deleting an empty converted Curry part succeeds; reopening the app does not recreate it; a week still plans with Base and Extras only; deleting a converted tag group removes it from every dish's `tags` and does not return on reopen.
- [ ] **Step 2: Run them** and confirm they fail on the refusal and the recreate.
- [ ] **Step 3: Remove `legacyPartIds` and its 31 callers' dependence on it** (Task 5 should have cut most; remove the rest) and the `deleteRefusal` branches. The manager buttons enable by the same empty-only rule.
- [ ] **Step 4: Verify** full suite and `npm run rule-cases`.
- [ ] **Step 5: Commit** `feat(library): the starting parts and tag groups can be deleted like any other`.

### Task 7: The assistant writes `tags` leaves in rules

**Files:**
- Modify: `src/assistant/prompt.ts`, `src/assistant/tools.ts`, `ASSISTANT_MATCH_FIELDS`, the library summary builder
- Test: `src/assistant/tools.test.ts`

**Interfaces:**
- Produces: the library summary lists each tag group with its value ids and names; a draft rule may match `{ field: 'tags', group: <id>, op: 'has', value: <valueId> }` in the same form the rule editor writes (read `src/rules/conditions.ts` for the exact leaf shape before writing the test).

- [ ] **Step 1: Write failing tests:** a draft matching a tag value validates and returns a draft; an unknown group or value id is rejected with a message naming it; the tools still write nothing.
- [ ] **Step 2: Implement** the summary and the allowed leaf.
- [ ] **Step 3: Verify** `npx vitest run src/assistant` then `npm test`.
- [ ] **Step 4: Commit** `feat(assistant): a drafted rule can match a tag value`.

### Task 8: Acceptance test, docs and final checks

**Files:**
- Create: `src/rule-cases/acceptance.test.ts` (or extend the Stage 4 acceptance test if one exists: search `grep -rln "Spice level" src` first)
- Modify: `docs/architecture.md` (remove "Meal parts (Stage 1-4)" caveats about derived old fields), `CLAUDE.md` vocabulary if it mentions the converted parts, the handoff (write `handoff-<date>-meal-parts-stage-5.md` only if anything is left)

- [ ] **Step 1: Acceptance test.** A Main/Side/Dessert library with a "Spice level" tag group, built through the same services the UI calls, plans a week with a dish in each part, honours a Spice-level rule, and survives a lock and a swap.
- [ ] **Step 2: Source check test.** A test greps `src` (excluding conversion, seed, upgrade code and tests) for `'base'|'curry'|'subzi'|'extra'` used as part names and for the removed field names, and fails on any hit.
- [ ] **Step 3: Update docs.**
- [ ] **Step 4: Full checks:** `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run rule-cases` (59+ cases, none `known`), speed within 10% of `main`.
- [ ] **Step 5: Commit** `test(plan): a Main, Side and Dessert library plans correctly with no code naming a part`, then open the PR with `superpowers:finishing-a-development-branch` once the user asks.

## Self-review notes

- Spec coverage: items 1→T1, 2→T2+T5, 3→T3, 4→T6, 5+6→T4, 7→T7, 8→T8.
- Risk: Task 5 touches about 20 live files and 73 test files; execute it as several compiling commits.
- Task 4's pull toward the base is described as a search-only nudge so that reported scores and justifications stay unchanged; if the implementer finds it cannot be done that way, stop and ask.
