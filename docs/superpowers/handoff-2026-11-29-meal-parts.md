# Handoff: user-defined meal parts, after Stage 5 (2026-11-29)

Read this first, then `CLAUDE.md`, `AGENTS.md` and `docs/architecture.md` (the "Meal parts" sections, Stage 5 last).
This replaces `handoff-2026-11-27-meal-parts.md` (state after Stage 4) and the Stage 5 note that was written earlier on this branch.

## Where things stand

Spec: `docs/superpowers/specs/2026-11-16-user-defined-meal-parts-design.md`; Stage 5 design: `specs/2026-11-28-meal-parts-stage-5-design.md`.

| Work | Plan | PR | State |
|---|---|---|---|
| Stages 1 to 4 | `plans/2026-11-16-*` to `2026-11-26-*` | #11 to #15 | merged |
| Stage 5: remove the old dish shape | `plans/2026-11-28-meal-parts-stage-5.md` | opened with this handoff | branch `feat/meal-parts-stage-5`, 9 tasks done |

After the Stage 5 PR merges: `git checkout main && git pull`.

## What Stage 5 did

- **Dexie v26:** saved meals are `parts: Record<partId, dishId[]>`; `meal_extras` is folded in and dropped. Each dish goes under its own `part_id`, falling back to its type's stored part.
- **Dexie v27:** stored rules on the old tag arrays (`dietary_tags`, `protein_tag`, `regional_tags`, `occasion_tags`) are rewritten to `tags` leaves. A value outside the old starting list is added to its tag group first (dishes' old lists too, so v28 keeps them on the dish). Only a corrupt rule, or one whose tag group was deleted, is left untouched and listed in a `rule-migration-v27` notice row, which `RuleMigrationNotice.tsx` shows.
- **Dexie v28:** dishes keep only `part_id`, `category_id` and `tags`. The row step is the pure `withoutOldFields` (`src/db/parts.ts`); a dish that cannot be given a part and tags keeps its old fields.
- **Converters gone:** `legacy-slots.ts`, `LegacyPlanSlot`, `convertedPartIds`, `legacyFields`. The rule-case harness plans and reads part slots.
- **Readers on `tags`:** the Library and picker filters, `retrieve`, and the assistant (it writes `tags` leaves and rejects the old tag fields).
- **Deletable parts:** the four starting parts and tag groups delete like user-made ones (empty only). `ensurePartsAndTagGroups` creates them only for a library with no parts and no dishes. A library with no parts plans an empty week with one "no parts" problem.
- **Planner (the only change to weeks):** a locked later-part dish pulls toward a first-part dish that brings it (a constant, search-only cost on the wrong base, `lockPulls` in `scorer.ts`); a replace move swaps a held dish in a part that holds many dishes (`solver.ts`, inside `REPAIR_ROUNDS`). The seeded weeks snapshot did not move; only rule-case weeks did.
- **Guards added:** `src/rule-cases/acceptance.test.ts` (Main/Side/Dessert with a "Spice level" group) and `source-check.test.ts` (a per-file allowlist, with a stale-entry check).
- Measured: main 93.5 ms, branch 92 ms (seeds 1 to 8, median of 5, interleaved). 131 rule-case tests, none known.

## Decisions (binding unless the user changes them)

- **A locked side pulls toward the base that brings it** (user chose this over keeping the old nudge). The cost falls on a base that does not bring it, never on one that does; no pull when nothing brings the dish.
- **The replace move is in** (user decision), so `avoided-dish-in-an-uncapped-part-at-sometimes` is no longer `known`.
- **Saved meals are deleted** (user decision, 2026-11-29): the feature has no UI and is removed, with a Dexie v29 that sets `meals: null` (see "What remains" 5). v26 stays as written.
- **Deleted things never come back** (user decision): the starting parts, tag groups, sample dishes and default rules seed only on a brand-new database, by a first-run flag, not by "no parts and no dishes".
- **Deleting a part or dish cleans up the rules that mention it** (user decision). A deleted reference is treated as "matches nothing" and the rule logic is simplified: `all(…, deleted, …)` can never hold, so the rule does nothing and is deleted; `any(deleted, X)` becomes `X` (rewritten); `not(deleted)` is always true, so the condition drops out and a rule left with none is deleted; a "must have at least one" rule on a deleted part cannot be met and is deleted; caps, extras limits and stock defaults for a deleted part are deleted; dish links naming a deleted dish or part are removed. Never drop a leaf from an `all` (that would broaden a rule).
- **Tag values outside the starting list are added, not skipped** (user decision): v27/v28 add such a value to its tag group and keep it on the dishes and rules that named it; only corrupt rules are skipped.
- **A stored rule left on an old dish field stops binding** and is named (Rules page "Not applied" badge, plan banner, v27 notice). A "must" rule left that way no longer holds.
- **`legacyPartIds` stays** as a strict helper for the seed, the rule-case library and tests; no live path calls it.
- Earlier decisions (locks per dish, caps, Strength words, value ids never reused) are unchanged; see the Stage 4 handoff.

## What remains

1. **Old vocabulary still live in a few non-conversion files**, allowed by name in `source-check.test.ts`: `CategoryKind` (`'base' | 'extra' | 'curry'`) and its readers (`getCategoriesByKind` and the `kind` index, `category-db.ts`, `LibraryLookup.tsx`, `RuleEditor.tsx` splitting categories by kind, `assistant/retrieve.ts`), and the part `legacy` key used by `rules/defaults.ts` (stock caps and extras limit found by marker) and `components/rules/presets.ts` (presets that find the starting Dietary group and its non-veg value by marker). Recommended direction (not yet decided): categories group by `part_id` and lose `kind` and its index with an upgrade; each part gets a "holds one dish / any number" setting so caps and limits come from the part, and presets let the user pick a tag group and value; then drop the `legacy` markers. One real decision inside it: should curry types be searchable by name in the assistant (today an accident of `kind`)? Plan it as its own stage after the cleanup above. The source check's part-name pattern matches quoted tokens only.
2. **First-run flag and no re-seed** (decided, to build): replace the "no parts and no dishes" re-seed in `ensurePartsAndTagGroups` and `seed.tsx` with a stored first-run flag; a library the user emptied stays empty and plans an empty week with the "no parts" problem.
3. **Rule cleanup on delete** (decided, to build; needs its own rule cases, tests and review): deleting a part or dish rewrites or deletes the rules that mention it, by the simplification in "Decisions". Removes the "not applied" noise for caps and extras limits. Open detail: the "no parts" problem still shows under the generic "1 rule could not be met".
4. **Rules v24 left unconverted** have no notice row; only the badge and the plan banner name them.
5. **Delete saved meals** (decided, in the Stage 5 PR): remove `src/types/meal.ts`, `addMeal`/`getAllMeals`/`deleteMeal` and their tests, the `meals` table type, and the doc mentions; add Dexie v29 with `meals: null` and a test opening a v28 database with meal rows; rewrite the v26 meals tests to open a v25 database at v26 explicitly. Dropping the table deletes any saved-meal rows; no UI could show them. `legacyPartIds` (kept strict for the seed, the rule-case library and tests) can go in the same clean-up if nothing else calls it.
6. **Old vocabulary freeze.** Stored-rule schemas (`matcher` FIELDS, `OLD_CONDITION_FIELDS`, `OLD_DISH_FIELDS`) must keep reading old rules until a later upgrade rewrites or drops them; freezing copies for the upgrades would let the live schema drop the old fields.
7. **Assistant `retrieve`** skips curry-kind categories by their stored kind (curry types are not searchable by name).
8. **Smaller deferred notes:**
   - a Library/picker filter keeps a stale tag id if that value is deleted mid-filter;
   - `o.field in TAG_FIELDS` in `rules-over-parts.ts` should be `Object.hasOwn`; no tests for a schema-failing rule or reopening after an unmapped rule;
   - lock-pull case (c) has a weak count margin and case (d) pins the base, so the base term is covered only by the unit test;
   - "no cap" in the code means "not capped to one" (`many = !single[k]`), the docs say "no cap";
   - the v26 fallback copies `withPart` inline; folded extras follow `meal_extras` key order;
   - no unknown-tag-id test for `simulate_with_rule`; the acceptance swap test waits for exactly two `generatePlan` calls;
   - the three Task 8 commits (`29dfc24`, `b130329`, `05ff36b`) end with `Claude Opus 5.5` instead of `Claude Sonnet 5.5`.
9. **Next milestone (`.planning/`, v1.4):** meal composition is done with Stage 5. Login (`phases/1002-add-user-login`) and plan sharing (`phases/1003-*`) are next and will end the "single device, local only" assumption; revisit the data-ownership rules in `CLAUDE.md` when they land. Both phase folders are untracked and not part of this PR.

## How the work has been run

- **Planning:** `superpowers:writing-plans`, plans in `docs/superpowers/plans/`; execution with `superpowers:subagent-driven-development` (the user chose it every time). The user also asked for the advisor to review the plan before execution.
- **Per task:** an implementer subagent, then a task reviewer; fix rounds resume the implementer, then a scoped re-review. Stage 5 needed fix rounds on Tasks 3 and 7 only.
- **End of a stage:** a whole-branch review on the most capable model, one fix wave, then a PR when the user asks.
- **Ledger:** `.superpowers/sdd/<plan>/progress.md` (git-ignored; the Stage 5 one was deleted when the stage finished, its items are above).
- **Weeks:** unchanged unless the user decides otherwise. Guards: `repair.snapshot.test.ts` and `npm run rule-cases`.
- **Speed:** at most 10% slower than `main`. Measure with `MEASURE_BUDGET=1 npx vitest run src/rule-cases/measure-budget.test.ts -t "generate time" --silent=false` in a `main` worktree and on the branch, interleaved.

## Environment notes

- **System Node is broken** (`libsimdutf.37.dylib`). Use `PATH=$HOME/.nvm/versions/node/v25.0.0/bin:$PATH`, or `brew reinstall node`.
- **Timeouts under load.** Rerun a failing file on its own before treating it as real. A normal `npm test` takes about 45 s.
- **Untracked files to leave alone:** `.planning/phases/1002-*`, `1003-*`, and `docs/superpowers/handoff-2026-11-26-meal-parts.md`.
- A subagent (`a08b5de70daf1fee2`) not started by this work kept resuming in the session; it was left alone.
