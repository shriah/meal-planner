# Handoff: user-defined meal parts, after Stage 4 (2026-11-27)

Read this first, then `CLAUDE.md`, `AGENTS.md` and `docs/architecture.md` (the "Meal parts (Stage 1)" to "(Stage 4)" sections).
This replaces `handoff-2026-11-26-meal-parts.md`, which covered the state after Stage 3.

## Where things stand

Spec: `docs/superpowers/specs/2026-11-16-user-defined-meal-parts-design.md`.

| Work | Plan | PR | State |
|---|---|---|---|
| Search budget, rule levels, repair loop | `plans/2026-11-16-*.md` | #7, #9, #10 | merged |
| Stage 1: data model and conversion | `plans/2026-11-16-user-defined-meal-parts.md` | #11 | merged |
| Stage 2: planner over parts | `plans/2026-11-18-meal-parts-planner.md` | #12 | merged |
| Stage 3a: stored rules and links over parts | `plans/2026-11-22-meal-parts-rules-a.md` | #13 | merged |
| Stage 3b: warnings, assistant, picker | `plans/2026-11-24-meal-parts-rules-b.md` | #14 | merged |
| Stage 4: library UI, plans stored by part | `plans/2026-11-26-meal-parts-library.md` | not opened yet | branch `feat/meal-parts-library`, 13 tasks done |

Open the Stage 4 PR with `superpowers:finishing-a-development-branch` (check `gh pr list` first). Put the speed numbers in the body: main 92.5 ms,
branch 93 ms (+0.5%; seeded library, seeds 1-8, median of 5, interleaved runs). The weeks snapshot (`repair.snapshot.test.ts`) is untouched.
After it merges: `git checkout main && git pull`.

## Decisions made in Stage 4 (binding unless the user changes them)

- **Storage moved forward from Stage 5 (user decision).** Plans are stored by part, locks by dish, and a v25 Dexie upgrade did it.
- **The four converted parts and four converted tag groups cannot be deleted until Stage 5.** User-made parts can be deleted when empty
  (their categories go with them); tag values and user groups can be deleted and leave every dish's `tags`.
- **Locks are dish ids per meal.** A part with any locked dish is pinned to exactly its locked dishes. A lock follows its dish's current part, and is dropped
  (and announced once) when the dish is gone or it would put a second dish in the first part. An empty part can no longer be locked.
- **Old dish fields are derived** (`legacyFields`), never read for decisions in converted code. A part without `legacy` has no `componentType`.
- **Value ids of a tag group are never reused** (`next_value_id`).
- **Stock defaults follow parts:** never-edited ones are rewritten when parts are added, deleted, moved or `varied` is toggled.
- **Caps:** `legacySlotCaps` and `appSingleParts` are removed. Restore defaults re-adds a cap only for a converted Curry or Subzi part with no cap rule at all.
- **Days show for every dish; Meals only for first-part dishes** (restores today's behaviour).
- **Rule cases use rules a user can write.** The "avoid Hot Sides at breakfast" case is an `exclude` scoped to breakfast at a `STRENGTH_WORDS` prefer strength.

## What remains: Stage 5

1. **Rule-case harness on part slots.** The harness keeps legacy-shaped weeks and pins (`LegacyPlanSlot`, `LegacyPins`) converted by
   `src/services/legacy-slots.ts`. Migrate the 59 cases (118 tests) to part slots (mechanical).
2. **Converters and old fields removed.** Delete `legacy-slots.ts`, `LegacyPlanSlot`, `convertedPartIds`, `legacyFields` consumers, then the old dish fields
   (`componentType`, `base_category_id`, `extra_category_id`, `curry_category`, the four tag arrays, `base_type`, `extra_category`) with a final additive-safe upgrade
   and its `rule-migration.test.ts` test. `retrieve`, the picker and the tab filters still read the old tag fields: move them to `tags` first.
3. **Saved-meals table.** `meals` / `meal_extras` (`src/types/meal.ts`) are still base/curry/subzi/extras shaped. Decide its new shape and upgrade it.
4. **Deletable converted parts and tag groups.** Today `legacyPartIds` throws when a converted part is missing and `ensurePartsAndTagGroups` recreates it at start.
   Once nothing finds parts by `legacy`, the delete refusal (`deleteRefusal` in `parts-edit.ts` and `tag-groups-db.ts`) can go.
5. **The lock-nudge question (still open).** With only Papad locked, `lockNudge` can push the meal off Rice. Options: nudge only when Rice is also locked, also pull toward
   Rice, or keep the current behaviour. A solver change moves weeks, so it needs the user's decision.
6. **Known solver gap.** In a part with no cap there is no replace move, so an avoided dish stays when a cheaper one exists. Known case:
   `avoided-dish-in-an-uncapped-part-at-sometimes` (its passing sibling `avoided-dish-in-an-uncapped-required-part` shows the gap appears only at Sometimes) (`src/rule-cases/cases/comes-with.ts`). Fixing it
   moves converted weeks, so it needs the user's decision on the snapshot.
7. **Assistant cannot write `tags` leaves in rules** (`ASSISTANT_MATCH_FIELDS`; the summary lacks tag ids). Dish drafts already carry part, category and tags.
8. **Acceptance test from the spec:** a Main/Side/Dessert library with a "Spice level" tag group, built in the UI, plans correctly, and no source outside conversion and seed names a part.

Smaller deferred items are in the Stage 4 ledger (`.superpowers/sdd/2026-11-26-meal-parts-library/progress.md`, lines marked `minor (deferred)`): a hidden meals rule kept
when a first-part dish moves, `LinkPreview` ignoring a pending part move, auto-names of tag rules orphaned by a describe wording change, single-value tags negation untested in the editor.

## How the work has been run

- **Planning:** `superpowers:writing-plans` writes plans to `docs/superpowers/plans/`. Execution uses `superpowers:subagent-driven-development`, which the user chose every time.
- **Per task:** an implementer subagent (task brief and `common.md` under `.superpowers/sdd/<plan>/`), then a reviewer. Fix rounds resume the implementer, with a scoped re-review.
- **End of a stage:** a final review, one fix wave, then `superpowers:finishing-a-development-branch`; the user asks for a PR each time.
- **Ledger:** `.superpowers/sdd/<plan>/progress.md`, every ruling recorded; the Stage 4 one is in the repo folder.
- **Weeks:** unchanged unless the user decides otherwise. Guards: `repair.snapshot.test.ts` and `npm run rule-cases` (59 cases, 1 of them known; 118 tests, as each case runs twice, at Stage 4's end).
- **Speed:** at most 10% slower than `main` (seeded library, seeds 1-8, median of 5). Measure with
  `MEASURE_BUDGET=1 npx vitest run src/rule-cases/measure-budget.test.ts -t "generate time" --silent=false` in a `main` worktree and on the branch, interleaved.
- **Rule cases, forms, commits:** as in `CLAUDE.md`.

## Environment notes

- **System Node is broken** (`libsimdutf.37.dylib`). Use `PATH=$HOME/.nvm/versions/node/v25.0.0/bin:$PATH`, or `brew reinstall node`.
- **Timeouts under load.** The machine is often loaded; rerun a failing file on its own before treating it as real. A normal `npm test` takes about 40 s.
- **Untracked files to leave alone:** `.planning/phases/1002-*` and `1003-*`, and `.claude/worktrees/agent-a359879d`.
- Temporary worktrees for speed runs go under the session scratchpad; symlink `node_modules`, and remove the link before `git worktree remove`.
