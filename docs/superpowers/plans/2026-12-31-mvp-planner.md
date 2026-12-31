# MVP track A: planner

Part 1, the planner missing valid weeks, is Stage 1 of `2026-12-31-rule-gaps.md`. This page is part 2: a meal can be skipped.

## What a user can do

- **Every week:** a rule of the new type "Skip a meal", for some days and some meals. "No breakfast on weekdays" is also a ready-made rule.
- **This week:** "Skip meal" on a meal of the plan board. The meal empties, its locks go, and the rest of the week stays as it is.
- **Undo:** "Plan this meal" on a skipped meal. The rest of the week stays.
- A skipped meal reads "Skipped" on the board, in the image and to the assistant. No rule counts it or complains about it.
- Regenerating keeps both one-off choices (skipped, and planned though a rule skips it). Everything else follows the rules as they are.

## Design

- **Stored rule:** `{ template: 'skip_meal', params: { scope: { days?, meals? } } }`, at least one of the two. No match and no strength.
  This is all the setup track has to write. It names no dish, category, part or tag, so `withoutReferences` leaves it alone.
- **Compiled:** "at most 0 dishes of any kind in these meals", marked `skips`, which takes the meals out of the week (`skippedSlots`). Rejected: an
  ordinary limit, which fights "each meal has one base" and every rule that asks for a dish; and reading the skip from the limit's shape, since a
  mistaken "never include anything" would then empty the week without a word instead of being reported.
- **Closed meals:** nothing is placed in one. A count over a meal, a day, some days or the week is dropped when every meal where it could be met is closed.
- **Stored plan:** `skipped: true` with empty parts. New optional fields: `skippedBy` (the rule's id, absent for a one-off skip) and `unskipped`
  (planned by hand though a rule skips it). Both are needed to tell a choice to keep from a result to work out again. Old plans need no upgrade,
  so skipping needs no upgrade. **Dexie v32** drops `active_plan`, which nothing reads since each week is one saved plan; a plan held only there is
  first moved to the week it was saved in.
- **Planning input:** `meals: { 'monday-breakfast': 'skip' | 'plan' }`, the choices made by hand. They win over rules.
- **Checking a stored plan** (picker, assistant) takes each meal as the plan has it: skipped meals are closed, the others are open.

## Decisions

- A locked dish wins over a skip rule: the meal stays and is planned around the lock, as locks do elsewhere. No warning.
- Skipping one meal does not re-plan the others. If the week then misses a minimum, the board says so.
- A rule that asks for more than the open meals can hold ("rice three times a day" with breakfast skipped) is still reported as broken.
- `explain_rule` names the meals a skip rule covers that the plan still holds dishes in (a rule added after the week was planned).

## Files

Planner: `types`, `scorer`, `plan`, `solver`. Rules: `templates`, `form`, `without-references`. Services: `plan-generation`, `pins`, `compare-rules`. Store:
`plan-store`. Board: `MealCell`, `PlanBoard`. Also the comparison table, assistant tools, presets and the rule-case runner.

## Tests

Rule cases for the rule, the one-off skip, a lock in a skipped meal and rules about skipped meals; planner tests for closed groups; store tests for skip, undo and
regenerate; component tests; a browser check at 390 px and desktop width.

## Left out

Skipping for a date range, skipping one part of a meal, a reason for a skip, skipping a whole day in one tap.

## Guided setup

One question, "Any meals you do not eat at home?", then the days of each meal chosen (weekdays to start with). Each meal makes one `skip_meal` rule. A meal
never eaten is asked nothing else, and how often and region counts are worked out from the meals left.

## Not done

"How often" over any N days in a row and "No repeats" within a day (stage 3 of the gap plan) are left for after the MVP.
