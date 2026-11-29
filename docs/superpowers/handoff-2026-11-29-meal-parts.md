# Handoff after meal parts Stage 5 (2026-11-28)

Stage 5 is complete: dishes keep only `part_id`, `category_id` and `tags` (Dexie v28), saved meals and stored rules are by part and tag (v26, v27), starting parts and tag groups are deletable, a locked side pulls toward the base that brings it, and the repair loop replaces an avoided dish in an uncapped part. See the Stage 5 section of `docs/architecture.md`.

What remains for a later stage:

- **Old vocabulary is still live in a few non-conversion files**, allowed by name in `src/rule-cases/source-check.test.ts`: `CategoryKind` (`'base' | 'extra' | 'curry'`) and its readers (`category-db.ts`, `LibraryLookup.tsx`, `RuleEditor.tsx`, `assistant/retrieve.ts` skipping curry categories), and the part `legacy` key used by `rules/defaults.ts` (stock cap and extras defaults) and `components/rules/presets.ts`. Finishing this means giving categories and stock defaults a name-free identity.
- **Re-seed policy.** A library emptied of every part and dish is re-seeded with the starting parts on reopen (a library with no parts cannot plan). Consider a first-run flag.
- **Stale cap rules.** Cap rules and extras-limit defaults stay stored and show "not applied" after their parts are deleted; the no-parts problem shows under the generic "1 rule could not be met".
- **Rules v24 left unconverted** have no notice row; they are named only by the "Not applied" badge and the plan banner. (v27's skipped rules, now only corrupt ones or ones whose tag group was deleted, do have a notice, shown by `RuleMigrationNotice.tsx`.)
- **Unused saved-meals functions** after the v26 fold, and the `legacyPartIds` helper (kept strict for the seed, the rule-case library and tests).
- **Old vocabulary freeze.** Stored-rule schemas (`matcher` FIELDS, `OLD_CONDITION_FIELDS`, `OLD_DISH_FIELDS`) must keep reading old rules until a later upgrade rewrites or drops them.
- **Assistant `retrieve`** still looks up the curry category type by its stored kind.
- Smaller deferred notes are in `.superpowers/sdd/2026-11-28-meal-parts-stage-5/progress.md` (stale tag filter ids after a tag value is deleted mid-filter, `Object.hasOwn` in `rules-over-parts.ts`, the weak count margin in one lock-pull rule case).
