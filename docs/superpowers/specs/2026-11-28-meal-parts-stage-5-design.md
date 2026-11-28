# Meal parts, Stage 5: remove the old shape (design, 2026-11-28)

Extends `2026-11-16-user-defined-meal-parts-design.md`. Source of scope: `handoff-2026-11-27-meal-parts.md`.
Stage 4 is merged (#15). This stage finishes the move to parts and removes the converters.

## Intent

After Stage 5 nothing outside the one-time conversion and the seed names knows what a "base", "curry" or "subzi" is.
A user-made Main/Side/Dessert library plans like the seeded one.

## Decisions (the user's)

- **Lock nudge (item 5):** a locked dish in a later part pulls the meal toward first-part dishes that bring it, as well as toward the
  curry or subzi a conditional link waits for. Weeks move.
- **Uncapped-part replace move (item 6):** add a replace move for a part with no cap rule. Case
  `avoided-dish-in-an-uncapped-part-at-sometimes` stops being known. Weeks move.
- Items 5 and 6 land together and the weeks snapshot (`repair.snapshot.test.ts`) is re-taken once, after both. Speed stays within
  10% of `main` (measure as in the handoff).
- **Saved meals (item 3):** `meals` stores `parts: Record<partId, dishId[]>`, the shape of a stored plan. `meal_extras` goes away.
  One additive Dexie upgrade converts existing rows, tested in `src/db/rule-migration.test.ts`.

## Work, in order

1. Rule-case harness on part slots; migrate the 59 cases (118 tests). Cases must still fail without their subject.
2. Move `retrieve`, the picker and the tab filters from the old tag fields to `tags`.
3. Saved meals table and its upgrade.
4. Solver: items 5 and 6, new rule cases first (see them fail), then the fix, then the snapshot and speed check.
5. Delete `legacy-slots.ts`, `LegacyPlanSlot`, `LegacyPins`, `convertedPartIds`, `legacyFields` consumers, then the old dish fields
   (`componentType`, `base_category_id`, `extra_category_id`, `curry_category`, the four tag arrays, `base_type`, `extra_category`) with a final upgrade and test.
6. Converted parts and tag groups become deletable: nothing finds a part by `legacy`; remove `deleteRefusal` (`parts-edit.ts`, `tag-groups-db.ts`)
   and the recreate in `ensurePartsAndTagGroups`.
7. Assistant can write `tags` leaves in rules (`ASSISTANT_MATCH_FIELDS`; add tag ids to its summary).
8. Acceptance test from the spec: Main/Side/Dessert library with a "Spice level" tag group built in the UI plans correctly; a grep-style test shows no source
   outside conversion and seed names a part.

## Non-goals

No new rule wording, no UI redesign, no login or sharing work.

## Left to the builder

Task split and plan files (`superpowers:writing-plans`), the harness migration mechanics, the exact replace-move design (bounded; both sides tested),
the deferred minor items in the Stage 4 ledger if cheap.
