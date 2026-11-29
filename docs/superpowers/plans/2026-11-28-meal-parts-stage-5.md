# Meal Parts Stage 5: Remove the Old Dish Shape — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nothing outside the one-time conversion and the seed names knows what a base, curry, subzi or extra is. A locked side pulls toward the base that brings it, and an avoided dish in an uncapped part is replaced.

**Architecture:**
- Tasks 1-5 are behaviour-preserving: the harness, the readers of old tag fields, the saved-meals table, the assistant and rule editor, and stored rules all move to parts and tags. Weeks do not change; `repair.snapshot.test.ts` stays green. Order matters: nothing may keep writing or matching old fields once Task 7 removes them.
- Task 6 is the only task that moves weeks (items 5 and 6, as two commits). Cases first, then the solver; the snapshot is re-taken once, after both.
- Tasks 7-8 delete the converters, the old dish fields and the delete refusal, each with an additive Dexie upgrade and a test. Task 9 is the acceptance test.
- Dexie versions: v26 saved meals, v27 stored rule leaves, v28 dish fields.

**Tech Stack:** TypeScript, Next.js (read `node_modules/next/dist/docs/` before any UI change, per AGENTS.md), Dexie, Zustand, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-28-meal-parts-stage-5-design.md` (extends `2026-11-16-user-defined-meal-parts-design.md`). Handoff: `docs/superpowers/handoff-2026-11-27-meal-parts.md`. Previous plan: `docs/superpowers/plans/2026-11-26-meal-parts-library.md`.

## Global Constraints

- Work is done when `npm test`, `npx tsc --noEmit` and `npm run lint` pass; Task 4 onward also needs `npm run rule-cases`.
- System Node is broken: prefix commands with `PATH=$HOME/.nvm/versions/node/v25.0.0/bin:$PATH`.
- Weeks are unchanged until Task 6. The planner stays deterministic for a seed.
- Speed: at most 10% slower than `main` (seeded library, seeds 1-8, median of 5; measure as in the handoff). `main` was 93 ms at the end of Stage 4.
- Every edge case found becomes a rule case that fails first. Every rule case fails without its subject (`rule-cases.test.ts` enforces it).
- Bounds on the search are deliberate: a changed bound needs a test for both sides.
- Dexie upgrades are additive; each has a test in `src/db/rule-migration.test.ts` that opens the previous version with realistic rows. The current version is 25.
- Forms save only what the user changed; any form or view reading `useLibraryLookup` is tested before and after `loaded`.
- Strength words come from `STRENGTH_WORDS` in `src/rules/levels.ts`; invent no other wording.
- Commits: `type(scope): what now happens, in plain English`, ending with the attribution line from the session reminder.

## Review Focus

- A user who deleted a converted part still opens the app and plans a week (Task 8 test).
- Old dish rows and saved weeks from v24 or v25 still upgrade after the old fields leave the types (Tasks 5 and 7 open v24 and v25 rows).
- A rule stored with an old match field (`componentType`, `curry_category`, `protein_tag`, any tag array) matches the same dishes after Task 5 and after Task 7. `rules-over-parts` does not convert tag-array leaves today.
- A locked side that no base brings leaves the base unchanged (Task 6 case c).
- A saved meal with an extra pointing at a deleted dish upgrades without throwing (Task 3 test).

---

### Task 1: Rule-case harness on part slots

**Files:**
- Modify: `src/rule-cases/types.ts`, `run.ts`, `expect.ts`, `report.ts`, `run.test.ts`, `repair.test.ts`, `repair.snapshot.test.ts`, `measure-budget.test.ts`, `cases/*.ts` (59 cases)

**Interfaces:**
- Produces: `CaseWeeks.parts: PartSlot[][]` for every case (the legacy `weeks` field leaves the harness); `PlanCase.pins?: WeekPartPins`; `CaseLibrary.partId(name: 'Base' | 'Curry' | 'Subzi' | 'Extras'): number` for the converted library; `expect.ts` helpers read part slots by part id. `legacy-slots.ts` stays until Task 7.

- [ ] **Step 1: Inventory.** `grep -rn "LegacyPlanSlot\|LegacyPins\|toLegacySlot\|\.weeks\b" src/rule-cases`; list each helper in `expect.ts` reading `base_id`, `curry_id`, `subzi_id` or `extra_ids`. Record in the ledger.
- [ ] **Step 2: Capture a strong baseline before any change.** A scratchpad script that, for every case and seed, dumps the planned `PartSlot[]` (before `spill` and `toLegacySlot`) and each expectation's `says`, `pass` and `got`. Statuses alone are not enough: a ported expectation can pass vacuously.
- [ ] **Step 3: Change `CaseWeeks`, `PlanCase.pins` and `run.ts`** so a converted library is planned and read as part slots (move `spill` into the one expectation that needs it, if any).
- [ ] **Step 4: Port the helpers, then the 59 cases.** Pins are `{ [partId]: dishIds }` through `lib.partId`; a held-empty curry or subzi is `[]`.
- [ ] **Step 5: Verify.** The same dump after the port has identical `PartSlot[]` for every case and seed and identical `got` text (a changed `got` is allowed only where it names an old field; write the reason in the ledger). `npm run rule-cases`: 59 cases, 118 tests, 1 known. `repair.snapshot.test.ts` unchanged and green.
- [ ] **Step 6: Commit** `refactor(rule-cases): cases plan and read weeks by part, with no legacy conversion`.

### Task 2: Tag readers move to `tags`

**Files:**
- Modify: `src/assistant/retrieve.ts:64`, `src/lib/filter-components.ts`, `src/components/plan/MealPickerSheet.tsx`, the Library tab filter bar (`ComponentTab.tsx` and its filters), `src/planner/test-utils.ts`
- Test: the matching `*.test.ts(x)` files

**Interfaces:**
- Consumes: `ComponentRecord.tags: Record<tagGroupId, valueId[]>`; the lookup's `tagGroups`.
- Produces: `filterComponents(components, active: Record<number, number[]>)` (tag group id → active value ids) replacing the dietary and regional arguments; `retrieve` scores from the value names in `tags`.

- [ ] **Step 1: Write failing tests:** a user-made Main with a "Spice level" value and none of the four old arrays is kept by `filterComponents` when its value is active and found by `retrieve` by value name.
- [ ] **Step 2: Run them**; confirm they fail on the missing old fields.
- [ ] **Step 3: Implement.** The filter bar renders the lookup's tag groups instead of the fixed dietary and regional lists. Drop `curry_category` from `retrieve`'s own-words list (that value is a category now).
- [ ] **Step 4: Test both load orders** of the filter bar and the picker (under `LibraryLookupProvider` before and after `useLibraryLookup().loaded`), and that a save with no edits writes nothing.
- [ ] **Step 5: Verify** `npm test`, `npx tsc --noEmit`; snapshot green.
- [ ] **Step 6: Commit** `refactor(library): the dish filters and the assistant's lookup read tags, not the old tag fields`.

### Task 3: Saved meals stored by part (Dexie v26)

**Files:**
- Modify: `src/types/meal.ts`, `src/db/client.ts`, `src/services/food-db.ts:144-180`, `src/services/food-db.test.ts`
- Test: `src/db/rule-migration.test.ts`

The saved-meals functions have no UI caller today (only `food-db.ts` and the schema); keep them on the new shape.

**Interfaces:**
- Produces: `MealRecord = { id: number; name?: string; parts: Record<number, number[]>; created_at: string }`; `addMeal(meal: Omit<MealRecord, 'id'>): Promise<number>`; `getAllMeals(): Promise<MealRecord[]>`; `deleteMeal(id: number): Promise<void>`. `MealExtraRecord` and `getMealExtras` are removed. Check in the installed Dexie whether a v26 `upgrade()` can still read `meal_extras` when v26 also sets that store to `null`; if it cannot, v26 folds the rows in and keeps the table, and v27 (Task 5) sets it to `null`.

- [ ] **Step 1: Write the upgrade test:** open v25 with a meal (`base_id`, `curry_id`, `subzi_id`) and two `meal_extras` rows, one pointing at a deleted dish; at v26 expect `parts` keyed by the converted part ids, the dangling extra dropped, no curry key for a meal without a curry, the extras folded into the extras part, and a second open changing nothing.
- [ ] **Step 2: Run it**; confirm it fails.
- [ ] **Step 3: Implement the v26 upgrade and the service functions;** port `food-db.test.ts`.
- [ ] **Step 4: Verify** `npx vitest run src/db src/services/food-db.test.ts`, then `npm test`.
- [ ] **Step 5: Commit** `feat(db): saved meals are stored by part, with the extras folded in`.

### Task 4: The assistant and the rule editor write `tags`, not old fields

Done before the old fields go, so nothing keeps creating rules that later stop matching.

**Files:**
- Modify: `src/assistant/prompt.ts:14,31,35` (examples and field list on `protein_tag`), `src/assistant/tools.ts`, `ASSISTANT_MATCH_FIELDS`, the library summary builder, `src/components/rules/editor/ConditionEditor.tsx:53-56`, `src/rules/conditions.ts:16`
- Test: `src/assistant/tools.test.ts`, the ConditionEditor test

**Interfaces:**
- Produces: the library summary lists each tag group with value ids and names; a draft may match `tags` (read `conditions.ts` and `matcher.ts` `flatTags` for the exact leaf shape before writing the test); prompt examples use tag or category leaves; the editor offers `part`, `id`, `category`, `tags`, `frequency` only. A stored rule with an old leaf still opens, shown as is, until Task 5 rewrites it.

- [ ] **Step 1: Write failing tests:** a draft matching a tag value validates; an unknown group or value id is rejected with a message naming it; a draft on `protein_tag` is rejected with a message naming `tags` as the replacement; the tools still write nothing; the editor's field list has no old tag field.
- [ ] **Step 2: Implement** the summary, the allowed leaf, the prompt and the editor list.
- [ ] **Step 3: Verify** `npx vitest run src/assistant src/components/rules`, then `npm test`.
- [ ] **Step 4: Commit** `feat(assistant): a drafted rule matches a tag value, and the rule editor offers no old tag fields`.

### Task 5: Stored rules match `tags`, `category` and `part` (Dexie v27)

**Files:**
- Modify: `src/db/rules-over-parts.ts` (rewrites `role`, `componentType`, `*_category_id` and `curry_category` leaves today; extend to `dietary_tags`, `protein_tag`, `regional_tags`, `occasion_tags`), `src/db/client.ts`, `src/rules/describe.ts` and `templates.ts` where they name old fields
- Test: `src/db/rule-migration.test.ts`

**Interfaces:**
- Produces: a rewrite beside the existing ones in `rules-over-parts.ts`: a tag-array leaf `{ field: 'dietary_tags', op, value }` becomes `{ field: 'tags', op, value: <valueIds> }` through the converted tag group's value ids (value id k is the k-th entry of the old list, as `legacyFields` derives them). A value beyond the list is left in place and reported as a rule issue, never dropped. v27 applies it to every stored rule, including owned rules and link conditions.

- [ ] **Step 1: Grep `defaults.ts`, `templates.ts` and `rules-over-parts.ts` for each old field name**; record in the ledger which are covered. Write the v27 test from the gaps: open v26 with stored rules matching on each old leaf (inside `and`/`or`/`not`, in a link's condition, in a dish's owned rule); run the matcher over the library before and after and expect the same dishes; a second open changes nothing; an unrewritable rule stays untouched with an issue.
- [ ] **Step 2: Run it**; confirm it fails for the tag-array leaves.
- [ ] **Step 3: Implement the rewrite and the v27 upgrade** (plus the `meal_extras` null from Task 3 if it was deferred).
- [ ] **Step 4: Verify** `npx vitest run src/db src/rules`, then `npm test`, `npm run rule-cases`; snapshot unchanged.
- [ ] **Step 5: Commit** `feat(db): stored rules that match the old tag fields match tags instead`.

### Task 6: A locked side pulls toward the base that brings it; an avoided dish in an uncapped part is replaced

Two commits, one snapshot re-take at the end. `repair.snapshot.test.ts` runs cases with pins, so the pull may move it too. Do not re-take after the first commit; record whether it moved.

**Files:**
- Modify: `src/planner/scorer.ts:589` (`lockNudge`), `src/planner/solver.ts` (search moves; nudge and `hasConditional` gate near 245-275), `src/rule-cases/cases/comes-with.ts`, `src/rule-cases/cases/locks.ts`, `src/rule-cases/repair.snapshot.test.ts` (re-take), `src/planner/solver.test.ts`
- Docs: `docs/architecture.md` (planner section)

**Interfaces:**
- Consumes: Task 1's part-slot harness.
- Produces: `lockNudge` charges a meal whose first-part dish does **not** bring a locked later-part dish while some first-part candidate does (the cost falls on the wrong base, never on a base that brings it); search-only, never in the reported score. A replace move for a part with no cap rule, bounded by `REPAIR_ROUNDS`.

Pull semantics, decided: no dish brings the locked side → no pull. The current base brings it → no cost. The current base does not but another could → cost. Unconditional "comes with" links count as well as conditional ones; the nudge exists today only under `hasConditional`, so the gate widens to "any link brings a locked dish". If widening it moves converted weeks that have no locks, stop and ask.

- [ ] **Step 1: Write the lock cases** in `cases/locks.ts`: (a) Rice brings Papad conditionally, Roti brings nothing, Papad locked at breakfast → the base is Rice in every seed; (b) the same with an unconditional link; (c) nothing brings the locked dish → the base equals the no-lock baseline; (d) the current base already brings it → unchanged. (a) and (b) must fail on today's code.
- [ ] **Step 2: Implement the pull.** `npm run rule-cases` changes only (a) and (b) from fail to pass; `npx vitest run src/planner`. Commit `fix(planner): a locked side pulls the meal toward a base that brings it`. Run `repair.snapshot.test.ts` and record whether it moved.
- [ ] **Step 3: Remove `known`** from `avoided-dish-in-an-uncapped-part-at-sometimes`; confirm it fails and nothing else does.
- [ ] **Step 4: Implement the replace move** for a part with no cap rule: swap one held dish for a candidate of that part when the score improves, bounded by `REPAIR_ROUNDS`, with tests for both sides of the bound. Converted **Extras** has no cap, so the move applies across the whole seeded library.
- [ ] **Step 5: Measure speed immediately** against `main` (handoff command, interleaved). Many extras candidates times rounds is the risk; if over 10%, narrow the move before going on.
- [ ] **Step 6: Re-take the weeks snapshot once** and review the diff. Expected causes: locks a link brings, avoided dishes in uncapped parts, and Extras the replace move improves. Record changed weeks per cause in the ledger; a change from any other cause is a bug.
- [ ] **Step 7: Run everything:** `npm run rule-cases` (none `known`), `npm test`, typecheck, lint. Commit `fix(planner): an avoided dish in a part with no cap is replaced by a cheaper one`.

### Task 7: Converters and old dish fields removed (Dexie v28)

**Files:**
- Delete: `src/services/legacy-slots.ts` and its test, `LegacyPlanSlot` in `src/types/plan.ts`, `convertedPartIds` in `src/rules/legacy-parts.ts`, `legacyFields` and `LEGACY_FIELDS` in `src/db/parts.ts`
- Modify: `src/types/component.ts` (drop `componentType`, `base_category_id`, `extra_category_id`, `curry_category`, the four tag arrays, `base_type`, `extra_category`, the union members and `COMPONENT_TYPES`), `src/planner/types.ts`, `src/planner/matcher.ts`, `src/planner/test-utils.ts`, `src/rules/{record,conditions,describe,templates,link-warnings}.ts`, `src/components/library/LibraryLookup.tsx`, `src/assistant/{prompt,retrieve}.ts`, `src/services/{parts-db,food-db}.ts`, `src/db/client.ts`
- Test: `src/db/rule-migration.test.ts`; 73 test files mention `componentType`, so expect a wide mechanical edit

**Interfaces:**
- Produces: `ComponentRecord = { id; name; part_id: number; category_id?: number | null; tags: Record<number, number[]>; frequency?; notes?; created_at }`. The v28 upgrade strips the removed fields from every dish row after `part_id`, `category_id` and `tags` are confirmed present (a dish missing `part_id` is converted first, as v25 did); it never overwrites those three.

- [ ] **Step 1: Write the v28 test.** Open v27 with realistic dishes carrying the old fields: expect rows holding only the new fields and a second open changing nothing. Also open v24 and v25 databases and expect them to reach v28 with the same result.
- [ ] **Step 2: Run it**; confirm it fails.
- [ ] **Step 3: Give the upgrade code local row types.** The v14-v25 upgrades (`legacy-v14.ts`, `legacy-rules.ts`, `plan-upgrade.ts`, the conversion in `parts.ts`) read the old dish fields; define their row types locally rather than using the removed `ComponentRecord` fields, so history still compiles.
- [ ] **Step 4: Remove the types, then fix by area** with `npx tsc --noEmit` after each: planner, rules, assistant, services, components, tests. No live code may read an old field.
- [ ] **Step 5: Add the v28 upgrade** in `client.ts`.
- [ ] **Step 6: Check nothing live names a part.** `grep -rnw "legacy" src` hits only conversion, seed and upgrade code (Task 9 turns this into a test).
- [ ] **Step 7: Verify** `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run rule-cases`; the Task 6 snapshot unchanged.
- [ ] **Step 8: Commit** `refactor(db): dishes keep only part, category and tags, and the converters are removed` (several commits by area if the diff is large).

### Task 8: Converted parts and tag groups can be deleted

**Files:**
- Modify: `src/services/parts-edit.ts` and `src/services/tag-groups-db.ts` (`deleteRefusal`), `src/db/parts.ts` (`legacyPartIds`, `ensurePartsAndTagGroups`), the Parts and Tag groups managers (disabled-delete reasons), and every remaining `legacy` read under `src/planner` (`PlannerPart.legacy` at `types.ts:29`; confirm `pivotPart` and `jointPart` in `solver.ts` are chosen by part shape, as they appear to be, not by `legacy`)
- Test: the matching tests, plus an app-start test

**Interfaces:**
- Produces: a converted part deletes under the same rule as a user-made one (empty only; its categories go with it); `ensurePartsAndTagGroups` creates the converted parts and groups only for a database that has none, and never recreates a deleted one.

- [ ] **Step 1: Write failing tests:** deleting an empty converted Curry part succeeds and reopening does not recreate it; a week plans with Base and Extras only; deleting a converted tag group removes it from every dish's `tags` and it does not return on reopen.
- [ ] **Step 2: Run them**; confirm they fail on the refusal and the recreate.
- [ ] **Step 3: Remove `legacyPartIds` and the remaining callers' dependence on it, the `deleteRefusal` branches and the planner's `legacy` reads.**
- [ ] **Step 4: Verify** the full suite and `npm run rule-cases`.
- [ ] **Step 5: Commit** `feat(library): the starting parts and tag groups can be deleted like any other`.

### Task 9: Acceptance test, docs and final checks

**Files:**
- Create or extend: `src/rule-cases/acceptance.test.ts` (run `grep -rln "Spice level" src` first and extend the Stage 4 acceptance test if one exists)
- Modify: `docs/architecture.md` (drop the derived-old-fields caveats in "Meal parts (Stage 1-4)"), `CLAUDE.md` vocabulary if it still mentions the converted parts

- [ ] **Step 1: Acceptance test.** A Main/Side/Dessert library with a "Spice level" tag group, built through the services the UI calls, plans a week with a dish in each part, honours a Spice-level rule, and survives a lock and a swap.
- [ ] **Step 2: Source check test.** Greps `src` (excluding conversion, seed and upgrade code, and tests) for part names used as `'base'|'curry'|'subzi'|'extra'` and for the removed field names; fails on any hit.
- [ ] **Step 3: Update the docs.**
- [ ] **Step 4: Full checks:** `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run rule-cases` (none `known`), speed within 10% of `main`.
- [ ] **Step 5: Commit** `test(plan): a Main, Side and Dessert library plans correctly with no code naming a part`. Open the PR with `superpowers:finishing-a-development-branch` when the user asks.

## Self-review notes

- Spec coverage: item 1 → T1; 2 → T2, T5, T7; 3 → T3; 4 → T8; 5 and 6 → T6; 7 → T4; 8 → T9.
- Risk: Task 7 touches about 20 live files and 73 test files; run it as several compiling commits.
- Task 6's pull stays search-only so reported scores and justifications do not change; if that cannot work, the implementer stops and asks.
