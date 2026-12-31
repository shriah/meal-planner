# First-run flag and rule cleanup on delete (design, 2026-12-05)

Follows `2026-11-28-meal-parts-stage-5-design.md` (merged). Source: the user's decisions on the Stage 5 handoff.

## Intent

Anything the user deletes stays deleted, and a delete never leaves a rule pointing at nothing. Today a library with no parts and no
dishes is treated as new and gets the starting parts back (`ensurePartsAndTagGroups`), and a deleted part, dish, category or tag
leaves other rules naming a missing id (planning skips them and lists them). Both are removed.

## Decisions (the user's)

- **Deleted things never come back.** A first-run flag decides "new library"; emptiness no longer does.
- **Rules are rewritten or deleted when what they name is deleted.** A rule that still has other conditions is rewritten; a rule
  that would do nothing is deleted.
- **After the delete, say what changed** (one line, e.g. "2 rules changed, 1 rule removed", opening the list).
- **Ask only where a cleanup would make the planner more permissive** (`require`, `only_allow`, `pairs_with` that lose their last reference): the delete confirmation lists those rules, each "Delete rule" (default) or "Modify rule" (kept, references removed, switched off). Everything else is automatic.

## Part 1: first-run flag

- A small `app_state` record in IndexedDB (additive Dexie v30, tested in `src/db/rule-migration.test.ts`) holds `initialised: true`.
  Set by the same transaction that gives a new library its starting parts, tag groups, rules and seed.
- **Upgrade (my call):** a library that already has a part or a dish gets `initialised: true`; a library with neither stays unset
  (it was never used, so it is genuinely new).
- `ensurePartsAndTagGroups` and `seed` create starting data only while the flag is unset. A library with no parts then stays with none.
- **Empty states (my call):** planning with no parts shows "Add a part to start planning" instead of failing; Parts and Library pages
  already work with an empty library.
- `restoreDefaultRules` stays: it is an explicit user action.
- Out of scope: an "undo delete", and a "reset library" button.

## Part 2: rule cleanup

One pure function in `src/rules` — `withoutReferences(spec, removed)` → `{ kind: 'same' } | { kind: 'rewritten', spec } | { kind: 'delete' }` —
and one service `cleanRules(removed)` that applies it to every stored rule inside the delete's transaction and returns the counts
and rule names. Deleting things call it; nothing else writes rules for deletes.

`removed` is any of: dish ids, part ids, category ids, tag group ids, tag value ids (`group:value`).

Treat a removed reference as matching nothing, then simplify:

| Where the reference sits | Result |
|---|---|
| a condition inside `all` | the group matches nothing: the rule does nothing, delete it |
| a condition inside `any` | drop that condition; delete the rule if no condition is left |
| a condition inside `not` | drop that condition (it would otherwise widen the rule) |
| a single condition, or a list of values | drop the removed values; delete the rule if no values are left |
| the part of a cap, limit or must-have-one rule | delete the rule |
| a stock default tied to a deleted part (`variety`, `spacing`, `sides-only-when-asked`, `extras-limit-*`, caps) | rewritten like any rule; deleted when its part list is empty. The default keeps its `default_key`, so "restore defaults" can add it back only if the user asks. |
| a dish's own links (owned rules) | links to a deleted dish, category or part are removed; links waiting for a deleted thing follow the existing `deleteComponent` rule (never widen) |

- A rule whose spec fails to parse is left alone (it is already skipped and named by planning).
- Same behaviour for every trigger: `deletePart`, `deleteComponent`, `deleteCategory`, `deleteTagGroup`, `deleteTagValue`.
  Category, tag group and tag value are my call: the same dangling-rule problem, and the same function.
- The existing owned-link code in `deleteComponent` and `deleteCategory` moves behind the same function so there is one set of rules.
- **Notice:** the deleting UI shows "N rules changed, M removed" with the rule names; the Rules page shows the result.
- `deletePart` keeps refusing while the part has dishes (unchanged).

## Non-goals

No new rule wording, no change to what rules mean, no login or sharing work, no `legacy` key removal.

## Tests

- Rule cases are rule-engine only, so cleanup is tested as a unit table (one row per line of the table above, per template) plus a service test per trigger, run on stored-style rules.
- `rule-migration.test.ts` for v30: an old library with dishes, one with only parts, and an empty one.
- "Deleted stays deleted": delete every part and dish, reopen, nothing is recreated.
- Opening a form or page before and after the library loads is unaffected (no form changes).

## Left to the builder

Template-by-template shape of `withoutReferences` (each template already lists its references through `references`), the exact notice
component, task split and plan.
