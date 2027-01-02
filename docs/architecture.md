# Architecture

The weekly plan is produced by a constraint planner: rules **score** a whole candidate plan, and a
search looks for the plan with the best score. Rules are data (templates), not code paths in the
generator.

## App flow

```mermaid
flowchart TD
    subgraph UI["UI (Next.js client)"]
        Home["/ Plan board"]
        Lib["/library Components + Categories"]
        RulesPage["/rules list, /rules/new + edit sheet: RuleEditor"]
    end

    subgraph Store["Zustand plan-store"]
        Gen["generateFresh / regenerate"]
        Edit["setLock / lockDay / swapDish"]
        Nav["navigateToWeek"]
        Exp["exportPlan"]
    end

    subgraph DB["Dexie (IndexedDB)"]
        Comps[("components")]
        Cats[("categories")]
        RulesT[("rules: { name, enabled, spec }")]
        Saved[("saved_plans")]
        Notices[("notices")]
    end

    subgraph Svc["Services"]
        Planning["planning.ts: load data, run in Web Worker"]
        Worker["plan-generation.worker: planFromData"]
    end

    subgraph Pure["Pure modules"]
        RulesMod["src/rules: templates, editor forms, legacy converter"]
        Planner["src/planner: matcher, constraints, scorer, solver"]
    end

    API["POST /api/export-plan (satori to PNG)"]

    Lib -->|CRUD| Comps
    Lib -->|CRUD| Cats
    RulesPage -->|validateDraft, describe, preview| RulesMod
    RulesPage -->|save| RulesT
    RulesPage -->|check draft| Planning

    Home --> Gen
    Home --> Edit
    Home --> Nav
    Home --> Exp
    Edit -->|locks become pins| Gen
    Gen --> Planning
    Comps --> Planning
    Cats --> Planning
    RulesT --> Planning
    Planning --> Worker
    Worker -->|compileRules| RulesMod
    Worker -->|planWeek| Planner
    Worker -->|plan + problems + skipped rules| Gen
    Gen -->|save| Saved
    Nav --> Saved
    Exp --> API
    RulesT -.->|v14 upgrade converts old rules, lists dropped ones| Notices
```

## Server routes, errors and headers

- **`src/server/request-guard.ts`** is what every public route goes through: JSON only, a body limit counted as it is read, a
  Zod schema, and a rate limit per client and per server instance. The limit is in memory: a restart forgets it and each
  instance counts on its own, so it stops accidents and simple abuse only. It trusts the last `x-forwarded-for` address,
  which is right behind exactly one proxy.
- **Image export.** `src/services/export-schema.ts` is shared by the plan store and the route. Satori measures the height. `fonts.ts` beside the route gives it Inter and,
  when a dish name needs one, the Noto font of an Indian script from `public/fonts`; a script with no font there is drawn as empty boxes.
  `src/lib/hand-over-file.ts` shares the image on a phone and downloads it elsewhere.
- **`DatabaseGate`** (`src/components`, over `src/db/open.ts`) opens the database and marks a new one as waiting for setup before anything reads it, and names the
  problem when it cannot: storage unavailable or full, an older tab blocking an upgrade, or a newer version in another tab
  (this tab then closes its connection, so old code never writes to a newer database). Pages listed in
  `PAGES_WITHOUT_DATABASE` show without it.
- **Error reports.** `error.tsx`, `global-error.tsx`, the gate and `src/instrumentation-client.ts` call `reportError`, which posts to
  `/api/client-errors`; that writes one line to the server log. A report (`src/lib/error-report.ts`) has the kind of error and
  positions in our script files, never the message or the page address, since those can hold personal data.
- **Security headers** are in `next.config.ts`. A new outside address called from the browser must be added to `connect-src`.
  `runPlanning` falls back to the main thread when the worker is blocked, so check that the worker itself still runs after a policy change.
- **`/privacy`** says what is stored and what leaves the browser. Change it with any feature that stores or sends something new.

## Rules model (`src/rules`)

A stored rule is `{ name, enabled, spec: { template, params } }`. Each template (never include, only
allow, always include, how often, no repeats, only at certain meals, leave out when, also include
when, only with these bases, never together, only on certain days, prefer/avoid) has a params schema, a compiler to planner constraints, a description, the ids
it references, and form metadata the editor is generated from. Count-based templates take a
`must` (hard) or `prefer` (soft) strength, and a `prefer` rule may set its own `cost` (1–10).

Every library starts with **default rules** (`src/rules/defaults.ts`): extras per meal, variety across
the week, no dish on the same or next day, sides only when a rule asks, and
frequent over rare dishes. A meal is therefore its base alone until a rule (for example "also include
when" or "always include") asks for a side. They are ordinary rules that can be edited or switched off;
their costs (2, 3, 2, 1) sit below a user's own `prefer` rules (10 by default). Those two are no longer defaults (v19 removes them from libraries
where they were still off and unedited, and otherwise drops their `default_key`). Each remaining default carries a stable
`default_key`, so it stays recognisable after a rename and "Restore defaults" can add back any that
were deleted without touching the ones that remain. They are written with the library's first dishes, in one
transaction (`saveSetup` or `skipSetup`), so nothing is ever half made. Prefer and avoid weights are shown as Slightly,
Moderately or Strongly (`LEVELS`, weight only); the stored numbers are unchanged.

The v20 upgrade merges a library that was seeded twice: categories with the same kind and name, and dishes with the same type
and name, are merged into the copy with the lowest id (`src/db/dedupe.ts`). Dishes, rules and plans that named a removed copy
name the kept one; a removed dish's own rules are dropped where the kept dish has one for the same slot and moved to it otherwise.

The v19 upgrade also removes duplicate unowned rules (same name, spec and enabled flag; the lowest id stays) and converts
exact-shape hand-written `require_with` pairings (unowned, no extra categories, `when` a single base `id` or `base_category_id`
leaf, components all existing curries, subzis or extras) into dish-owned served-with links, keeping strength, scope and enabled.
It merges into a dish's existing served-with link only when enabled, strength and scope match; otherwise the hand-written rule
stays, trimmed.

### Meal parts (Stage 1)

Design: `docs/superpowers/specs`. Meal parts (user-defined: Base, Curry, Subzi, Extras today) are being built in stages. Stage 1 only
stores them next to today's fields; nothing reads them yet, so nothing visible changed. The old fields (`componentType`,
`base_category_id`, `curry_category`, `extra_category_id`, the tag arrays) stayed the source of truth until Stage 4 and were removed from stored dishes in Stage 5 (v28).

- **Tables (v21).** `parts` (`src/types/part.ts`: name, position, `varied`) and `tag_groups` (`src/types/tags.ts`). A dish gains `part_id`,
  `category_id` and `tags` (group id to value ids). `CategoryKind` gains `'curry'`: one category of the Curry part per curry type in use,
  named by the stored type value and hidden from the category UI. (The kind is gone since v29; see Stage 5.)
- **Conversion.** `src/db/parts.ts` is a pure converter (`convertLibrary`, `convertDish`; `CONVERTED_PARTS`, `CONVERTED_TAG_GROUPS` fix the
  names and order: Base, Curry, Subzi, Extras; Dietary, Protein, Region, Occasion). The v21 upgrade runs it over stored rows, keeping every dish, rule and plan.
- **New databases and the first-run flag (v30).** "New library" is decided by a stored flag, never by emptiness: the one `app_state` row
  (`src/db/app-state.ts`). `startLibrary` (`src/db/new-library.ts`, run by `openDatabase`) marks a database nobody used as
  `{ initialised: true, setup: 'pending', cuisines: [] }` and puts nothing else in it; guided setup makes the library (see "Cuisines"). One that holds dishes or parts and was
  never marked is only marked. Anything the user deletes stays deleted, even a library emptied of every part, tag group and dish. The v30 upgrade marks a library that has any part,
  dish, tag group, rule, category or saved plan as started and writes nothing else. No upgrade below v30 may read `app_state`, which does not exist there.
  `isInitialised` and `markInitialised` return Dexie promises rather than being `async`: an async wrapper called inside a transaction's async chain lost the transaction.
- **Reading and writing dishes.** A dish is stored as `part_id`, `category_id` and `tags` only; a save writes exactly the fields it is given
  (`saveComponent`/`updateComponent` in `src/services/food-db.ts`), and `addCategory` sets `part_id`. Parts, tag groups, tag values and curry categories are matched by id, never by name,
  so renaming is always safe.

### Meal parts (Stage 2)

Design: `docs/superpowers/specs`. The planner now works over parts. Storage, locks, pins and lock keys kept today's shape until Stage 4 moved them (see Stage 4), so nothing
visible changed except the two cap rules on the Rules page, and a converted library plans the same weeks as before (`repair.snapshot.test.ts`).

- **Input.** `ModelInput.parts` (`PlannerPart`: id, name, `varied`) lists the meal's parts in order; the first holds exactly one dish. A solver slot
  is one dish list per part (`SlotState.parts`), `PartSlot` and `PartPins` are the same by part id. Each dish carries its `part_id`, and an
  assignment names the part it is placed in (`part`); the dish's own part is `c.part_id`.
- **Single and many.** A part is single (one dish) when the first part, or when a hard per-meal cap of 1 selects it (`cappedPart`, `capped` in
  `builtinConstraints`); otherwise it holds many. Only many parts get the "no dish twice" built-in, and the pick, swap and descent moves change
  single parts while add/remove moves change many parts.
- **Rules reach the planner as rules about parts.** Stage 2 rewrote every `role` and `componentType` leaf of a compiled constraint to a `part` leaf
  (`src/rules/legacy-parts.ts`, `constraintOverParts`). Stage 3a stores rules over parts, so that rewrite now only serves rules still holding the
  old leaves. The files that still name base, curry, subzi or extras are listed under Stage 3a.
- **Cap rules.** "At most one Curry per meal" and "At most one Subzi per meal" (`capRules` in `src/rules/defaults.ts`) replace the built-in one curry
  and one subzi. They are Always `limit` rules with no default key, added by the v22 upgrade (only when the library has dishes), a new library and the
  rule-case runner, and the user can edit, disable or delete them. They have no default key; since Stage 4 "Restore defaults" re-adds a deleted one (see Stage 4).
- **Boundary caps (removed in Stage 4).** `legacySlotCaps` once added structural caps of 1 for Curry and Subzi because a stored plan held one of each. Storage now holds part slots, so only the cap rules limit a part; deleting one allows two curries (see Stage 4). The planner supports many dishes per part (`parts.test.ts`: Main, Side, Dessert).
- **Guards.** `buildModel` throws `InvalidConstraintError` for any `role` leaf (a rule the rewrite missed would silently match nothing) and for
  `slot_part` in a constraint that is not a built-in; `slot_part` is planner-internal and names where a dish is placed.
- **Joint part and locks.** The joint part is the first single part after the first (the curry): the base+curry move changes it with the first part.
  `lockNudge` counts locked dishes of every other part after the first, leaving the joint part out (`pivotPart` in `solver.ts`). The repair
  sweep no longer skips it: a curry only a conditional link brought leaves where it breaks a hard rule (rule case `sweep-takes-out-a-brought-curry`).

### Meal parts (Stage 3a)

Design: `docs/superpowers/specs`, plan `docs/superpowers/plans/2026-11-22-meal-parts-rules-a.md`. Stored rules and links now name parts. Weeks do not
change except where an upward link flips (below); `repair.snapshot.test.ts` is untouched.

- **Part identity.** A part and a tag group carry `legacy` (the converted name it began as: Base, Curry, Subzi, Extras; Dietary, Protein, Region,
  Occasion), written by v23 and by `addCuisines`. Renaming a part keeps `legacy`. Code that needs "the curry part" (presets, caps,
  the conversion) reads the stored marker, never the name. Any part or group can be deleted (Stage 5), so live code never requires all four:
  `typePartIds` (`src/rules/legacy-parts.ts`) gives the type-to-part ids only while all four parts remain, and `rulePartsOf` uses it to
  rewrite rules still naming `role`/`componentType` (otherwise such a rule is named as not planned). The strict `legacyPartIds` (throws on a
  missing part) is for the rule-case library and tests only. A library with no parts plans an empty week with one problem
  (`NO_PARTS_MESSAGE`, `plan-generation.ts`), and the plan page says "Add a part to start planning" with a link to the library.
- **Rule shapes.** Leaves are `part` and `category` (a category id), not `role`, `componentType`, `base_category_id`, `extra_category_id` or
  `curry_category`. `only_allow`, `skip_when` and `no_repeat` take part ids (`no_repeat` without parts means every part; v24 writes them explicitly).
  Descriptions and the editor read part names from the stored parts. A rule naming a deleted category reads "category #n".
- **Every rule is planned as stored.** The Stage 2 stock-default substitution (`partsSpec`: a default equal to the stock spec followed `varied`) is
  gone. A default plans over the parts it lists. Stage 4 must rewrite never-edited stock defaults when parts are added, removed or `varied` is toggled.
- **Link shapes.** `LinkTarget` is `{ part, kind }` (kind: category or dish; `src/rules/owned.ts`). Any part may link to any part in the UI;
  the rule is always modelled top to bottom, a higher dish decides and a lower one follows:
  - **comes** (`comes:<target>`, `comes_with`): the owner brings a dish of a lower part.
  - **serve** (`serve:<target>`, `require_with`): the owner is added when a dish of a higher part is in the meal. Today's "served with bases" is the serve
    link to the first part. "Papad comes with Sambar" (Extras over Curry) is stored as "when Sambar is in a meal, Papad is added".
  - A comes link into the owner's own part (a sibling) exists only for a part that is not the first and is not capped at one per meal (today, extras).
    It is never wrong-way, and a comes link may name a `when` for any part except the part it brings into and the first part (the model allows this; the link editor offers a
    wait only to a first-part owner's link, on the capped parts after the first that sit above the target's part: extras wait on curry and subzi, subzi on
    curry, curry on nothing, and a stored wait stays editable).
  - `offersLink` and `addableSlots` take the parts and the capped parts (read from the cap rules), so a dish is offered only links that mean something.
- **v24.** Converts stored rules and links to these shapes in one transaction (`src/db/rules-over-parts.ts`, `convertRuleSpec`), keeping every rule. A stock
  default becomes `defaultRules(parts)`'s spec for its key; an edited one gets the plain leaf conversion. Existing upward links flip: a subzi or extra that
  "comes with" a curry becomes "added when that curry is in the meal". An upward comes link with a `when` stays comes (flipping would lose its condition;
  today's UI cannot make one) and the wrong-way check names it. Flipped links keep their old rule names until renamed.
- **Frozen builders.** v14 to v22 keep writing the shapes of their own time: `src/db/legacy-rules.ts` (v15 to v22 builders, a copy of the id remapping v20 used)
  and `src/db/legacy-v14.ts` (the v14 converter and its dependencies). Only `src/db/client.ts` and db tests may import them (an isolation test enforces it).
  Each upgrade test now ends at v24, and asserts v24 output.
- **Wrong-way links.** After a reorder (Stage 4) a comes link whose target is not below its owner, or a serve link whose target is not above it, is skipped by
  `compileRules` and named as a rule issue; the link list shows the same notice. Nothing is deleted.
- **Solver.** A dish placed in any part brings its pairings: a base brings Sambar, Sambar's serve link brings Papad (chained, up to `BRING_ROUNDS`). Adding or
  removing a dish in a many-dish part brings or takes its pairings, in other parts or its own.
- **Rule-case runner.** A case may carry its own parts (`PlanCase.library`, `CaseWeeks.parts`), so cases run on any parts (Main, Side, Dessert); the default rules
  are built over the parts the library has, but a custom library gets no default cap rules (they exist only for the converted Curry and Subzi), so a case that
  needs a cap writes it as a rule. A case may declare `issues` it expects (rule issues such as a wrong-way link); unexpected issues still fail it. Helpers that read the
  legacy weeks throw on a custom library.
- **Files that still name base, curry, subzi or extras.** Only conversion, seed, upgrade and stored-rule code does; `src/rule-cases/source-check.test.ts` lists each such file with its
  reason, and a new file naming a part or a removed dish field fails it (Stage 5).
- **Stage 3b** closed the list that Stage 3a left open (next section). Removal does not cascade to an orphaned side until polish, as before.

### Meal parts (Stage 3b)

Design: `docs/superpowers/specs`, plan `docs/superpowers/plans/2026-11-24-meal-parts-rules-b.md`. Link warnings, the rule form, the assistant and the
picker now read parts. Unlike Stage 3a, two planner fixes move weeks, only where the conflicts below occur (decided 2026-11-25).

- **Warnings over capped parts.** `link-warnings.ts` reasons about `singleParts(parts, rules)`: the parts a cap rule holds to one dish per meal (since Stage 4 only cap rules count; `appSingleParts` is gone). The assistant uses the same
  function. Messages use part names. A dish without `part_id` gets no link warnings.
- **Rule form categories.** The category field of a rule offers categories by part: `pairs_with` takes the first part's categories; `require_with`
  takes the uncapped parts after the first (converted libraries: Extras only), labelled with the part only when more than one part offers categories.
  A stored category outside that set still round-trips.
- **Assistant over parts.**
  - The slice (`summary.parts`) lists each part with its id and categories. `propose_rule` matches `part`, `category` and the other `CONDITION_FIELDS`
    (the four tag arrays, not `tags`). A draft using an old field (`componentType`, `role`, `base_category_id`, `extra_category_id`, `curry_category`)
    is refused.
  - `propose_dish` and `propose_pairing` take one `links` argument, by part. A part above the dish means served with it (the dish is added when one of
    them is in the meal); a part below means the dish brings it (`bringMode`); a dish's own part only where `offersLink` allows. The draft reports the
    dishes it linked.
  - A side that links to the first part is a serve link (it used to be an error).
  - Link targets match by exact name or id only, never by a single fuzzy search hit ("Rice" does not become "Lemon Rice").
  - Dish drafts (`componentType`, `base_category`, `extra_category`, `curry_category`, the tag arrays) stayed on the old fields until Stage 4; the assistant's dish drafts are now stored by part (see Stage 4).
- **Picker.** A dish picked by hand re-plans its meal (`replanMeal` in `plan-store.ts`). A base pick frees the meal's other parts, as before. Any other
  pick runs two passes: the first plans the meal with the pick pinned and the other parts free, to find what the pick brings; `settleMeal`
  (`src/services/pins.ts`) keeps the meal as picked plus only the sides the pick brings, chaining through `PairedSide.by` (not sides the base brought);
  the second pass pins that meal, so every rule is checked on it.
- **Planner fixes** (rule cases pin the fixed behaviour):
  - The repair sweep's curry exemption is gone: a curry that only a waiting link brought can be swept when it breaks a hard rule
    (`sweep-takes-out-a-brought-curry`).
  - A higher part's Always link wins a one-dish part over the sides of lower parts. The solver (`fits`) lets it take the part from a dish held only by
    lower sides; the scorer charges the missing Always pairing as a hard problem, no longer suppressed, including a pinned or hand-picked lower dish brought by a lower part's link
    (`two-links-bring-a-subzi` and the locked-subzi case). A conditional Always link is never hard, so against a locked lower dish it stays a soft problem (`locked-lower-subzi-meets-a-conditional-higher-link`).
  - `pivotPart` keeps the joint move and `lockNudge`. `repair.snapshot.test.ts` is untouched.
- **What stays.** No removal cascade (removing a dish leaves a side it brought). Since Stage 4 a pick replaces one dish of its part (or, from "Add", joins it) instead of the whole part.
- **Closed from the Stage 3a list:** link warnings over cap rules, the assistant, the joint part, a flipped subzi to curry link where the higher part's link wins and the lower one is reported, and the picker bringing for a hand-picked dish. Condition editor fields and presets over parts were already done before this branch.

### Meal parts (Stage 4)

Design: `docs/superpowers/specs`, plan `docs/superpowers/plans/2026-11-26-meal-parts-library.md`. Parts, categories and tags are edited in the library, and plans are
stored by part. Weeks on a converted library do not change (`repair.snapshot.test.ts` untouched; generating a week measured +0.5% against `main`: 92.5 ms
vs 93 ms, seeded library, seeds 1-8, median of 5). Storage moved forward from Stage 5 by the user's decision.

- **Storage (v25, `src/db/plan-upgrade.ts`).** `PlanSlot` is `{ day, meal_slot, parts: Record<partId, dishId[]> }` (`WeeklyPlan.slots`); every converted part key is present,
  `[]` when empty. Locks are `DishLocks = Partial<Record<MealKey, dishId[]>>`: one lock per dish, not per role. `upgradeSlot` and `upgradeLocks` convert stored
  active and saved plans in one transaction. A lock on an empty curry or subzi is dropped; a locked extras list becomes one lock per extra. v25 also gives
  every dish a `part_id` (and `category_id`/`tags` where it lacked them) and adds the `components.part_id` index. `LegacyPlanSlot` (the old shape) remains for the upgrade
  (the rule-case harness and `legacy-slots.ts` converters were removed in Stage 5).
- **Locks.** A part with any locked dish is pinned to exactly its locked dishes (unlocked ones are dropped, none are added). A lock follows its dish: `pinsFromLocks`
  pins each locked dish in its current `part_id`. It is dropped (and counted in `droppedLocks`; the board says "N locks no longer fit and were removed" once) when its
  dish was deleted or when it would put a second dish in the first part. A locked empty part no longer holds on Regenerate (an empty part cannot be locked).
- **Source of truth.** `part_id`, `category_id` and `tags` (group id to value ids) are stored and read. Stage 4 derived the old dish fields from them; Stage 5 removed
  them (v28). A category belongs to its part through `part_id` only (v29 removed `kind`). Dish writes never touch a field the edit did not change.
- **Editing parts, categories and tag groups.** `src/services/parts-edit.ts` (`addPart`, `renamePart`, `movePart`, `setPartVaried`, `deletePart`),
  `category-db.ts` (`addCategory({ part_id, name })`, rename, delete) and `tag-groups-db.ts` (groups and values; `multiple` toggle). UI: `PartsManager`,
  `CategoryManager`, `TagGroupsManager` and the dish form (`ComponentForm`: part, category from that part, tags by group, move to another part). Each form keeps a baseline, so a
  save with no edits writes nothing. Renaming is always safe. Any part, starting ones included, can be deleted
  only when no dish is in it (its categories go with it); any tag group can be deleted. Deleting a tag value or a group
  removes it from every dish's `tags` (a group's key goes even where it held no value); value ids are never reused (`TagGroupRecord.next_value_id`, optional, defaulted on read). A dish form offers Meals only for first-part dishes and Days for every dish.
- **Stock defaults follow parts.** `syncStockDefaults(before, after)` (`parts-edit.ts`) rewrites never-edited stock defaults (those deep-equal to `defaultRules(before)`) to
  `defaultRules(after)` whenever a part is added, deleted, moved or has `varied` toggled. An edited default is left alone.
- **Storage caps removed; cap restore.** `legacySlotCaps` and `appSingleParts` are gone: a part holds one dish only when the first part or a hard per-meal cap of 1 says so.
  A converted library still has its two stored cap rules, so it plans as before; deleting "At most one Curry per meal" now allows two curries (rule case). Restore defaults
  re-adds "At most one X per meal" for a converted Curry or Subzi part that has no cap rule at all (a disabled or edited cap is not duplicated).
- **Tag rules.** Rules may match any tag group (`tags` leaves with group and value ids) and any part, so a Main/Side/Dessert library with a "Spice level" group plans
  (acceptance rule cases). `missingReferences` (`src/rules/record.ts`) learns `tags` leaves: a rule naming a deleted tag value or group is skipped and named
  ("refers to tag #5:2, which no longer exists"), as for deleted parts and categories. A delete cleans these rules itself (see Rule cleanup on delete), so this is now only
  what planning reports for a rule left over from before, or one the cleanup could not read.
- **Plan board and meals.** The store and board hold plans by part. Each dish has its own lock and swap, each part row an "Add" (hidden on the first part while it holds a dish). A
  dish under a deleted part shows in an "Other" row. A hand pick replaces one dish of its part, or joins it from "Add". Meals list dishes in part order (`src/services/meal-order.ts`).
- **Assistant.** `propose_dish` takes a part, category and tags by name or id and stores them; the old dish fields are gone from drafts. It cannot yet write `tags` leaves in rules.

### Meal parts (Stage 5)

Design: `docs/superpowers/specs/2026-11-28-meal-parts-stage-5-design.md`, plan `docs/superpowers/plans/2026-11-28-meal-parts-stage-5.md`. Stage 5 removes the old dish
shape. Weeks on the seeded library did not change (`repair.snapshot.test.ts` untouched); the acceptance test is `src/rule-cases/acceptance.test.ts`.

- **Saved meals (v26, dropped in v29).** v26 stored a saved meal by part like a plan slot, with its extras folded into their part, and dropped `meal_extras`; each dish is grouped
  under its own `part_id`. Saved meals had no UI and were deleted (user decision): v29 drops the `meals` table and its rows. v26's body is unchanged (now a named function); its tests open a v25 database at
  v26 only (`upgradeSavedMealsV26`).
- **Stored rules (v27, `src/db/rules-over-parts.ts`).** A rule matching the old tag fields (`dietary_tags`, `protein_tag`, `regional_tags`, `occasion_tags`) is rewritten to match
  `tags`. A value name outside the old starting list (in a rule, or in a dish's old list, which v21 dropped from its tags) is first added to its converted group as a new value
  (`addOffListTagValues` in `client.ts`, run at the start of v27 and again of v28), and a single value given to a list operator reads as a list of one. Names are compared
  trimmed and ignoring case, as the app compares value names (`tagNameKey`), so a rule saying `Keto` also matches dishes tagged `keto` (the old engine compared exactly), and
  an empty name adds no value. Only a corrupt rule (a value that is not a name or is empty, an operator the field did not take, several values where one goes, a rewrite the
  rule schema rejects) or one whose tag group was deleted is left untouched; a notice row (`rule-migration-v27`) names it, and at planning it is skipped and named as a rule
  issue. A dev database already at v27 keeps the rules the earlier v27 skipped: v28 does not retry the rewrite (main is at v25; v27 and v28 are unreleased).
- **Old tag names by position.** The upgrades and the seed map an old list name to value id k when it is the k-th entry of the old list (`tagValueIds`). This assumes the starting
  group's values were never renamed or reordered; a renamed starting value still answers to its old name.
- **Dishes (v28).** A dish keeps only `part_id`, `category_id` and `tags` (v28 fills in a missing category or tags from the old fields first, and adds to a dish's tags the
  values of its old lists' off-list names; a group of one value per dish gains one only while the dish has none). The code that derived the old
  fields is gone; `convertDish` remains only for the rule-case library and the upgrades. A rule still on an old dish field is skipped and named, never planned.
- **Deletable starting parts and groups.** Any part with no dish, and any tag group, can be deleted. `ensurePartsAndTagGroups` creates the starting parts only for a library with no
  parts and no dishes (a library with no parts cannot plan; `NO_PARTS_MESSAGE` says so).
- **Lock pull.** A locked side pulls the meal toward a base that brings it. The pull is search-only: reported scores and justifications do not change.
- **Replace move.** A part with no cap (not capped to one dish) had no replace move, so an avoided dish stayed when a cheaper one existed (rule case
  `avoided-dish-in-an-uncapped-part-at-sometimes`). The repair loop's replace move now swaps such a dish (see the planner section).
- **Categories by part (v29).** A category belongs to its part through `part_id`; the `kind` (`'base' | 'extra' | 'curry'`) a starting part's category carried is stripped
  by v29 (the pure row step `withoutCategoryKind` in `src/db/parts.ts`), and the `kind` index goes (`categories: '++id, name, part_id'`). A category without a `part_id` keeps
  its kind and is left as it was (none should exist: v21 gave every category a part, and `addCategory` requires one). The old shape lives on as `OldCategory`
  (`src/db/old-category.ts`) for the upgrades and the seed. Readers group by part: the Rule editor's options for the old `base_category_id` and `extra_category_id` fields are
  the categories of the part marked `base` or `extra`, and the curry types ("lentil curries", "curry types" in the link editor) are the categories of the part marked `curry`.
  The assistant's `retrieve` now offers and matches the Curry part's categories by name like any part's (user ruling; it skipped curry-kind categories before).
- **Old vocabulary kept only for stored rules.** The words base, curry, subzi, extra and the old dish fields stay only where stored data or stored rules speak them: upgrades v14 to
  v29, the seed, the rule schemas and describers that read rules saved before parts (`planner/matcher.ts`, `rules/conditions.ts`, `rules/record.ts`, `rules/describe.ts`), the
  assistant's refusal lists and the rule-case library. One live use is not stored-rule vocabulary and the source-check allowlist carries it: the part `legacy` key in
  `rules/defaults.ts` and `components/rules/presets.ts` (and the curry-type and old-field readers above, in allowlisted files). `src/rule-cases/source-check.test.ts` allows
  each file by name with a reason; its part-name pattern matches quoted tokens only, so it is a floor, not a proof.

Rules that are invalid or refer to deleted components or categories are skipped and named, never
applied with a changed meaning.

A rule may be owned by a component (`owner_component_id`, at most one per template), edited on that
component's form (`comes_with` is owned-only: `OWNED_ONLY_TEMPLATES`, hidden from the Rules page and the assistant's rule templates, and its `of` must pin one kind of dish); the Rules page does not list owned rules, and a link to one goes to its dish. Any dish can own a list of **goes with / never with**
links (`DishLink` in `src/rules/owned.ts`). A link has a mode, a target, values, a strength and an optional scope. The target is
a part and a kind (`LinkTarget`): the categories of another part (base categories, extra categories, curry types today) or specific dishes (bases, curries,
subzis, extras); a dish is never offered its own kind where a meal holds only one, and a dish is offered its own part only where a meal may hold two. "Only with" limits the dish to the chosen values, "never with" keeps it away from them; none chosen is no rule. Both modes
of one target may be set at once, each as its own rule (`with:<target>`, `never:<target>`). A dish may also **come with** sides
(`comes:<target>`, a `comes_with` rule): a base, curry, subzi or extra brings one of the chosen side dishes (or a side of the chosen
categories) into its meal, so Idiyappam can come with Kerala Stew. A dish may hold several comes links of one kind, each its own
rule. An old "only with" link to side targets still compiles as the limit it was and is listed with a note; editing it stores it as
comes. A curry, subzi or extra may also be
**served with** specific dishes or categories of a higher part (`serve:<target>`, a `require_with` rule the dish owns): whenever one of them
is in the meal, the dish is added. Served with the first part is how a side is added to a base (see Stage 3a for the part-based shapes). The planner plans a base together with
its served-with dishes (see **Pairings as units** below); picking a base by hand on the plan re-plans only that meal through the
planner: `pinsForMeal` in `src/services/pins.ts` pins every other meal exactly, every part (a part with no dish pinned
to `[]`), so the meal's sides follow every rule and locked dishes stay. Pins and locks work by part and dish
(`pinsFromLocks` groups each locked dish by the part it is in now). The store and the board hold plans by part and locks by
dish: each dish has its own lock and swap, each part row an "Add", and dishes under a part deleted since show in an "Other" row
with no lock, swap or add. A lock `pinsFromLocks` cannot keep (a dish gone, a second dish in the first part) is let go after a load
or Regenerate and counted in `droppedLocks`, so the board says so once. The re-plan is applied only if the meal is still as
picked, and a replaced base takes the sides it brought with it. Meals list their dishes in part order (by position), then Other
(`src/services/meal-order.ts`): the board, export, `diffPlans` and `ComparisonView`.

Strength is one set of words, `STRENGTH_WORDS` in `src/rules/levels.ts`: **Always** (`must`), **Usually**, **Often** and
**Sometimes** (`prefer` with cost 10, 6 or 3). Links, the Rules page cost select and the assistant all use it. A stored cost
reads back as Usually at 8 or more, Often at 5 to 7 and Sometimes at 4 or less, so older links keep their meaning. A scope limits a link to some days or meals. Storage is unchanged: "only with base categories" is a
`pairs_with` rule (which also accepts `scope`, editable on the Rules page), every other link ("never with", or "only with" a dish or a non-base category) an `avoid_with` rule whose other
side is the dish type plus the (negated) categories; a comes link is a `comes_with` rule and a served-with link a `require_with` rule.

On the dish form, "Goes with" is a list of sentences (`describeLink`, with `shortLink` for the row badges in
`src/rules/link-text.ts`), each with Edit and Remove, and an "Add link" flow (`src/components/library/links`) with a searchable
option picker and optional day and meal limits. `addableSlots(ownerPart, links, targets, parts, capped)` in `src/rules/owned.ts` lists the slots Add may still fill: every mode `linkModes` offers from the owner's part to each target (`linkTargets` lists them), except a slot the dish already fills. A bring slot below the first part ("comes with", or "served with" a higher part) may be repeated, so a dish may hold several. `LinkEditor` offers, per target, the modes `linkModes` returns: to the first part the bring mode ("Served with" or "Comes with"), "Only with" and "Never with"; to any other part the bring mode and "Never with"; to the owner's own part "Comes with" and "Never with", only where `offersLink` allows (not the first part, not a part capped at one per meal). Existing links always stay listed and editable. A stored link that is switched off (as the v19 upgrade may leave a hand-written pairing) is
marked "(off)" and stays off until it is changed and saved, which switches it on; `propose_pairing` treats it as not in force. Links are tracked by rule id (`DishLink.ruleId`; `readOwned` keeps every link, `linkChanges` diffs the form's links against the stored ones, and `saveComponent(..., links)` and `pendingRules(..., links)` take them), so links left untouched are never rewritten on save. `link-warnings.ts` shows
warnings: a contradiction between modes, nothing plannable to pair with, and a link hidden by another dish's meal or
day limits. Warnings block Save when a meal could not hold both, since it holds one curry and one subzi: a second curry (or subzi)
**Always** served with the same base, two **Always** comes links of one kind that name no dish in common, and an Always served-with
link against an Always comes link that leaves no room for it (checked from either dish's form), and a meal-level clash: a dish
always brings a curry (or subzi) whose own Always comes link to the other role shares no dish with the dish's own Always link
to that role (blocked only when every dish the link may bring clashes; also checked from the curry's form, against a dish
that always brings only that curry). A base's clashes are judged by the category chosen in the form. A narrowing warning (a dish always
served with the base makes the other chosen dishes unreachable) does not block. The comes-related clash checks skip scoped links.
Only a conflict the edit introduces blocks; one already stored does not. `propose_dish` and `propose_pairing` refuse the same thing (`propose_pairing` judges the draft together with the dish's links in force, and refuses only a clash on a drafted link). The form also lists, read only, "Other rules mentioning this dish" (linking to `/rules#rule-<id>`), and in edit mode
a "Preview on this week" button that compares the current plan with and without the unsaved links
(`compareRuleSets` and `pendingRules` in `src/services/compare-rules.ts`; it needs a stored plan). Rows and forms share one
library lookup (`LibraryLookup.tsx`: dishes, categories and all rules, provided by `ComponentTab`; outside it, the hook runs its
own queries).

Served with is edited on the lower dish; comes with on the dish that brings the lower one (a base included); Manage Categories has
no pairing editor. A dish's specific days
are an `only on certain days` (`allowed_days`) rule (any day, weekdays, weekends or specific days);
"never plan automatically" is an `exclude` rule. Occasion tags are only descriptive (`fasting`,
`festive`). Owned rules are renamed and deleted with their component and lose a deleted value
instead of being skipped, keeping the link's scope and strength; a link left with no value is removed. With nothing chosen, a dish
goes with any base, any curry and any day (it owns no rule). The meal picker marks a choice as an override
when scoring the current plan with it adds a hard violation, so every rule counts there, not only
pairings.

The Rules page groups rules as "Your rules" and "Planner defaults" (the last collapsed), with a
search box; dish settings (owned rules) are not listed there. A plan problem carries a plain `reason` (the rule's description, or a
built-in's label) and a `message` that adds where; links of the form `/rules#rule-<id>` and
`/library#dish-<id>` scroll to a rule or dish, highlight it and open its editor; a link to a dish
setting goes to the dish that owns it. A rule being edited is checked against the
library automatically once editing pauses.

### Skipped meals

A meal can be left out of the week (plan: `docs/superpowers/plans/2026-12-31-mvp-planner.md`).

- **Every week:** a `skip_meal` rule, scoped by days, meals or both. It compiles to a per-meal count marked `skips`. `buildModel` takes such constraints out of scoring
  and turns them into closed slots (`skippedSlots`, `CompiledModel.closed`): the solver fixes every part of a closed slot empty, and a count is not asked of a
  meal, day, run of days or week when every meal where a dish of the library could meet it is closed.
- **By hand:** `ModelInput.meals` (`MealChoices`) says `skip` or `plan` for a meal and wins over rules. A pinned dish also keeps its meal.
- **Stored** on `PlanSlot`: `skipped` with every part empty, `skippedBy` (the rule; absent when skipped by hand) and `unskipped` (planned by hand against a rule).
  Planning a week again passes only the choices made by hand (`mealChoices`); checking a stored plan or changing one meal takes every meal as it is (`mealsAsPlanned`).
- An `exclude` rule matching every dish is not a skip: it stays a rule that cannot be met, and is reported.
- **The current week (v32).** `active_plan`, a second copy of the running week, is dropped; a plan held only there first moves to the week it was saved in.

### Cuisines

Design: `docs/superpowers/specs/2027-01-01-cuisines-design.md`. What a library starts with is data: one file per cuisine in `src/cuisines` (`types.ts` says what a cuisine is), listed in
`index.ts`. No code asks which cuisine it is.

- **`addCuisines(library, ids)`** (`add-cuisines.ts`) is pure and returns the library with the cuisines it was not given yet. It only adds. Rows already there are the same objects in the
  result, except a tag group that gains a value and a stock default rule that follows a new part. `readLibrary` and `storeLibrary` (`src/services/library-rows.ts`) are the database side.
- **Given once.** `app_state.cuisines` holds what a library was given; absent means `['indian']` (every library made before cuisines). A given cuisine is never offered again, and a part, tag group or
  tag value an earlier cuisine brought that is no longer there was deleted and is not made again. New ids start past every id any stored row names, as a saved week may name a deleted dish.
- **Parts** are found by `legacy`, which gained `side`. Main dishes go to the first part. Cuisines without parts of their own share Main and Side and five categories (`common.ts`).
- **A mix** keeps each side away from the main dishes of cuisines that do not have it ("No curry with Italian dishes", `avoid_with`). Setup reads those rules (`keptFrom`) and asks for a curry *or* a main
  dish that takes none, so an Always rule never keeps pasta off the table. Ingredients with two names go by the one of the cuisine that says so (`calls`).
- **Diet tags** are checked against the ingredients in `src/cuisines/cuisines.test.ts`: an ingredient whose name could hide meat, fish, egg or rennet must say it does not (`Vegetarian parmesan`,
  `Egg-free wheat noodles`) or be counted as meat or egg.
- **The Indian file** adapts `src/db/seed-data.ts`, which stays in the old terms because the upgrades and the rule cases read it.

### Guided setup

`/setup` turns a few answers into ordinary stored rules (plan: `docs/superpowers/plans/2026-12-31-mvp-setup.md`).

- **Questions are data** (`src/setup/questions.ts`). A question's choices come from the library and the earlier answers; one with no choices is not
  asked, so a deleted part, category or tag takes its question with it. An answer is a list of choice ids. The first part and the varied parts after it are the meal
  and its sides; diet, fish and region tags are found by the group's `legacy` marker and value id (`convertedTag` in `src/db/parts.ts`).
- **Answers to rules** (`src/setup/rules.ts`): one maker per kind of answer, each result validated by `validateDraft`. A region is a preferred weekly count
  (`REGION_SHARE`), not a `prefer` rule, which would leave no other region.
- **Meals not eaten at home** become `skip_meal` rules, one per meal. How often and region counts are worked out from the meals left (`mealsAWeek`, `meatDays`).
- **The cuisine comes first** and everything after it is asked of `setupLibrary(stored, chosen)`: the stored library with the chosen cuisines, not stored yet. Nothing is written before the end, so
  going back and choosing others costs nothing; answers about rows are then forgotten (`aboutRows`), the diet is kept. The cuisine (on a first run) and the diet have to be answered (`required`).
- **Which meats.** Somebody who eats meat or fish chooses between the proteins of the library's own meat and fish dishes, and egg (`proteinChoices`). Those not chosen become
  one rule under the key `diet` ("No beef or pork"), and nothing later in setup offers them.
- **Skipping** gives the cuisines chosen so far, or the one marked `whenSkipped`, with the diet answered or a visible rule "No meat, fish or egg".
- **An even mix.** When nobody leans to one of several cuisines, each gets a preferred minimum of main dishes (`EVEN_SHARE`): a curry and a subzi cost the plan more than a pasta, so weeks drifted.
- **Which rules are setup's** (`setupChanges` in `src/services/setup-db.ts`). Its rules carry `setup_key`; `updateRule` sets `setup_edited` when a person changes the name
  or the spec. A run replaces only keyed rules that are not edited and still on, and only those of steps that were not skipped. An edited or switched-off one stays and keeps its
  key to itself. Rules without a key are never changed. Clean-ups after a delete do not count as edits. The category meal rules a cuisine brings carry keys (`mealSetupKey`), being the
  starting answer.
- **Starting links.** The Indian cuisine gives idli, dosa, masala dosa, uttapam and pongal a Usually "comes with" link to the chutneys and Sambar
  (`seededComesWith`), and keeps Sambar and Rasam the extras away from the curries of the same name.
- **State** is on the `app_state` row: `setup` (`pending` is written only by `startLibrary`) and `setup_answers`, the starting point of the next run. `SetupGate` sends the week, shopping, library and rules pages to `/setup` while
  pending; settings stay open for signing in or restoring a backup. The review plans a trial week (`trySetup`) and names what it could not keep.
- **Checked by** `src/setup/households.test.ts`: real households over the Indian library on eight seeds, read from the dishes rather than the rules; `src/setup/cuisines.test.ts` does the same for each cuisine and mix.

### Rule cleanup on delete

Deleting a part, dish, category, tag group or tag value rewrites or removes the stored rules that name it, in the delete's own
transaction. Nothing else writes rules for a delete.

- **Pure core** (`src/rules/without-references.ts`). `withoutInMatcher(matcher, removed)` treats a removed reference as matching nothing and simplifies:
  a leaf loses the removed value (`'nothing'` when none is left; `hasAll` and `eq` on it are `'nothing'`, `neq` on it is `'everything'`), `all` is `'nothing'`
  if any child is and drops `'everything'` children, `any` is `'everything'` if any child is and drops `'nothing'` ones, `not` swaps the two. The field-to-reference
  mapping is `refKindOf` in `templates.ts`, shared with `matcherRefs`. A tag value `"g:v"` is removed by `tags` or by `tagGroups` naming `g`.
  `withoutReferences(spec, removed)` returns `same`, `rewritten`, `delete` or `ask`, per template:

  | Template | Result |
  |---|---|
  | `exclude`, `limit`, `allowed_meals`, `allowed_days`, `prefer` | `match` cleaned; left matching nothing or everything: delete |
  | `no_repeat` | as above; `parts` loses removed parts, emptied: delete (left out it would widen to every part) |
  | `avoid_with` | `match` or `with` left nothing or everything: delete |
  | `skip_when` | `when` as above; `skip` loses removed parts, emptied: delete |
  | `require_with` | `when` as above; `components` and `categories` lose removed ids, both emptied: delete |
  | `comes_with` | `match` and `of` as above; `when` loses ids, an emptied list or a removed part key: delete |
  | `require` | match left nothing: **ask** (can never be met); left everything: delete |
  | `only_allow` | `parts` emptied: delete (it compiles to nothing); match left nothing: **ask** (it would forbid the whole part); left everything: delete |
  | `pairs_with` | match left nothing or everything: delete; `categories` emptied: **ask** |

  A list that was already empty is left as it is (a rule `id in []` stays); only a list this delete emptied is `'nothing'`. A stock default that sync rewrites
  from a list of parts to none (`syncStockDefaultsReport` names them) is deleted by `deletePart`, exactly those. `ask` carries the cleaned spec (a vacuous match is stored as `{ any: [] }`; a `pairs_with` may hold `categories: []`, which no longer parses; the Rules page still opens such a rule in the editor so it can be fixed, and a kept-off `require` reads "Always include a dish (none chosen yet)").
- **A dish's own link** (`withoutOwnedLink`, the code `deleteComponent` and `deleteCategory` used to hold) is cleaned by what it says, not by its stored shape: it loses
  removed dishes or categories from `values` and removed dishes from `when`, is deleted when a list empties or its target part or a waited-for part is removed, and is
  rebuilt with `linkRule`. This keeps "only with" from becoming "never with anything else" when its last value goes. `cleanRules` uses it for every rule with an owner
  whose spec reads as a link, and `withoutReferences` for the rest.
- **Service** (`src/services/rule-cleanup.ts`). `cleanRules(removed, decisions?, parts?)` applies it to every rule that parses (disabled ones included; a rule that does not
  parse is left alone, planning names it), writes only rules that change, keeps `id`, `name`, `enabled` and `default_key`, and returns `{ changed, removed, switchedOff }`.
  An `ask` rule is deleted unless `decisions[ruleId]` is `'modify'`, which keeps it switched off with the references removed. `previewCleanup(removed)` lists the `ask` rules
  without writing. Both run inside the delete's transaction (tables `rules`, `parts`, `notices`).
- **The five deletes** (`deleteComponent`, `deleteCategory`, `deletePart`, `deleteTagGroup`, `deleteTagValue`) take an optional `decisions` and return the result; each has
  a `previewDelete…`. `deletePart` runs `syncStockDefaults` first, then `cleanRules` over the part and its categories (using the parts from before the delete to read links),
  so an unedited default is rewritten by sync and an edited one cleaned like any rule.
- **Notice.** A `rule-cleanup` notice (`NoticeRecord.kind`, optional `changed` list of `{ id, name, reason }`; no Dexie version change) accumulates what deletes did
  and is shown again by a later cleanup (a dismissed notice starts over). `RuleCleanupNotice` shows "N rules changed, M removed, K switched off" with the names, linking
  rules that still exist to `/rules#rule-<id>`, on the Library and Rules pages. Each delete confirmation (`RuleDecisions`) lists the `ask` rules with "Delete rule" (default) or
  "Modify rule".

## Planner (`src/planner`)

```mermaid
flowchart TD
    A["Constraints: built-ins + compiled rules"] --> B["compileModel: matchers to closures, groups"]
    B --> C["Construction: fill 21 slots, pins first, softmax over candidates"]
    C --> D["Local search (late acceptance): change, swap, first part + joint part, add/remove a dish of a many-dish part"]
    D --> E{"No hard violations and no improvement for N iterations, or the step budget (or time cap) reached?"}
    E -->|no| D
    E -->|yes| H["Repair loop, rounds until one keeps nothing (at most REPAIR_ROUNDS): descent, add, replace, re-pick, polish; sweep and retry only with a conditional link"]
    H --> F["Best plan found"]
    F --> G["Best plan + score (hard, soft) + justification per violated group"]
```

Every step that places a dish brings its pairings with it (see below), so a base is always scored with its sides in place.

- **Count** constraint: select assignments (component + part + day + meal), group them (slot, day,
  meal, week, per component, sliding k-day window), optionally only where a trigger exists in the
  same group, and bound the count with hard and/or soft min/max.
- **Prefer** constraint: soft cost or reward per matching assignment.
- **Score** is lexicographic: any hard violation outweighs every soft cost.
- **Built-ins** are only the structure of a meal: the first part holds one dish, each dish sits in its own part, no dish twice in a part that holds many.
  Everything else is a stored rule, including "At most one Curry per meal" and "At most one Subzi per meal"
  (`capRules`, added by v22 and with a new part of a cuisine). A part with a hard per-meal cap of 1 holds one dish (`capped`).
- **Pair** constraint: when a meal holds a dish matching `when`, it should also hold a dish matching `of` (a set of candidates);
  missing it is a hard violation (`must`) or costs `cost` (`prefer`).
- Locked parts of the plan are **pins** the search never moves; rules they break are reported.
- **Leftovers** (`ModelInput.leftovers`) are pinned dishes cooked for an earlier meal. A count over one meal sees them as any dish. A count over
  several meals leaves them out of its maximum, which says how often a dish is made, unless that maximum is 0, which says it may not be
  eaten; its minimum counts them (`atMost` in `scorer.ts`, rule cases `leftover-*`). Nothing reads a rule's name or type for this.
- A **locked side pulls its meal** toward a base that brings it (`lockNudge`, added to the search's score only, never
  to the reported score or its justifications). For a locked dish of a part after the first (not the joint part: a
  locked curry does not pull) that some base brings by a link, plain or conditional, a meal whose free base does not
  bring it pays the cheapest way to get there: the link's cost for the base, and the cost again when the link waits for
  a curry or subzi. That charge does not depend on the meal's curry, so a meal whose base cannot bring the dish (the base
  that brings it is not allowed there) is not pulled toward a curry (`locked-side-base-not-allowed-at-the-meal`). A base
  that brings it pays nothing for the base; when its link waits for a
  curry or subzi the meal lacks, it pays that link's cost once, which pulls toward the curry (rule case
  `when-curry-lock-nudge`). A locked dish no base brings pulls nowhere. Rule cases: `locked-side-pulls-to-*`,
  `locked-side-no-link-brings-it`, `locked-side-base-already-brings-it`.
- The **repair loop** runs after the random search: a round runs the move kinds in a fixed order, each over the whole week
  (descent: every single change of a free base, curry or subzi, kept if it strictly improves; add: in a free part with no cap, every dish the meal does not hold, with what it brings, kept if it strictly improves, since random steps can miss a dish a rule names at one meal (`three-courses-in-one-lunch`); replace: in a free part with
  no cap (on a converted library, the extras), every swap of one held dish for a candidate of its part the meal does not
  hold, kept if it strictly improves, so an avoided dish in a part a rule requires gives way to a cheaper one (unit
  members and sides only a conditional link brought stay); re-pick of a link's dish;
  sweep of conditional sides that break a hard rule; polish: drop a side whose removal improves; retry of a refused
  conditional side). Polish keeps its own part-major order over the week: part by part, in order (on a converted library: curry, subzi, then
  extras, the extras last dish to first). Sweep and retry run only when a link waits for a curry or subzi (a
  conditional link); without one the kinds are descent, add, replace, re-pick and polish. Rounds repeat until one keeps nothing, for at most `REPAIR_ROUNDS` (10). Re-pick and retry keep
  not-worse changes, so each remembers across rounds what it already tried. The safety cap does not cut it short.
- **Search budget** (`src/planner/budget.ts`): the random search runs `searchBudget` iterations, where
  `clamp(36000 + 150 * dishes + 400 * pairs, 36000, 200000)`, and stops earlier on a plateau (3000 iterations with no
  improvement and no hard violation). Steps, not time, decide the result, so a plan for a given seed does not depend on machine
  speed, unless the safety cap fires. Derivation: `docs/superpowers/plans/2026-11-16-planner-search-budget-measurements.md`.
- **Safety cap**: `timeLimitMs` is only a cap (`SAFETY_CAP_MS`, 10 s). When it cuts the search short, Generate or Regenerate
  shows "Planning took too long on this device, so this is the best week found in 10 seconds. Regenerate to try again." in
  `PlanProblemsBanner`. The note is not stored, and the meal picker and previews ignore it.
  The cap stops only the random search; the repair loop after it is bounded by its round count, so a capped Generate can run a little past 10 s.

### Pairings as units

Design: `docs/superpowers/specs/2026-11-08-pairing-units-design.md`. A base and its **Always** pairings are one unit: choosing
Pongal means choosing Pongal with the Sambar always served with it. Softer pairings (Usually, Often, Sometimes) bring their
side along when it fits and give way otherwise. Either way, a pairing never makes its base less likely to be planned.

- **Compiling.** An enabled `require_with` that names specific dishes, and a `comes_with` rule (one pair whose `of` is all
  the dishes it names), compile to `pair` constraints (`must` makes units, `prefer` makes asked-for sides); `require_with`'s
  `extraCategories` stay ordinary counts. Any one candidate meets a pair, and a pair with no candidate in the library is ignored. A pairing's scope limits where it applies.
  **Levels.** `compileRules` gives every count and prefer constraint a `level` (`src/planner/constraints.ts`; pairs have none),
  set by the template from the rule's params and origin and by `levelOf` in `src/rules/record.ts`. It is derived at compile
  time, never stored. The Rules page shows it as a badge (`ruleLevel`), and the scorer reads "gives way to" from the level alone:

  | Level | Rules | Gives way to |
  |---|---|---|
  | `rule` ("Your rule") | hand-written rules that are not frequency rules (never include, only allow, always include, meals or days, leave out when, never together, "how often" per meal), and the minimum half of a split count | nothing |
  | pairs ("Brings a dish") | comes with, served with, "also include when" | nothing; they bring dishes |
  | `dish` ("Dish limit") | a dish's own owned rules (days, meals, only/never with), the extras-per-meal default caps, retired defaults still stored | Always pairs (units) |
  | `frequency` ("Frequency") | "how often" per day or week with a maximum, no repeats, prefer and avoid, hand-written or owned; the variety, spacing and sides-only-when-asked defaults | any pair (units and asked-for sides) |

  A brought dish sits below the dish that brought it, so frequency rules never make that dish rarer. A frequency count with a
  minimum too is split in two (`rule:<id>:<i>` keeps the minimum on the `rule` level, `rule:<id>:<i>:max` is `frequency`).
  A hand-written rule that is not a frequency rule still beats a link: "never include Papad" stops Rice's link.
- **Scoring.** Each score works out every meal's unit members and asked-for sides from the `pair` constraints whose trigger is
  present. A unit member is not counted by `dish` and `frequency` constraints (its own days, meals, links, never-auto, the defaults);
  an asked-for side is not counted by `frequency` ones, so every frequency rule yields to asked-for sides too. A unit member does not trigger rules owned by its meal's base.
  `rule`-level constraints and built-ins never give way. Where one capped part (curry or subzi) is wanted by several pairs of a base, the first
  (Always before softer, then lowest rule id) is charged; a later one that shares a candidate with it is charged too (one dish can meet both), and a disjoint one is suppressed
  (reported as a conflict, not charged). Between dishes of different parts a higher part decides: a missing Always pairing gives way to a
  unit member holding its part only when a dish of the same or a higher part brought it, and `bring` lets an Always pairing take a one-dish
  part from a unit member only lower parts bring (Idli's Avial over the Beans Poriyal served with Sambar; rule case `two-links-bring-a-subzi`).
  Nothing is stored: plans, `explainPlan`, `slotConflicts` and draft checks
  all see the same result as the solver.
- **Solving.** Placing a dish (construction and every move) brings its pairings in the same step, into free parts only and
  never over a pin, then their own pairings (up to `BRING_ROUNDS`). This holds in every part: a dish served with a curry follows that curry whether a base brought it or the search placed it, and adding, removing or replacing a dish of a many-dish part (a curry, where curries have no cap) brings or takes its pairings, a dish of the same part too (rule cases `another-subzi-beside-one-the-children-refuse`, `veg-curry-beside-every-non-veg-curry`: moved alone, such a dish broke its own link and was never planned). Two dishes of one part that bring each other do not exempt or hold each other (`mutual`), so nothing keeps them in a week that does not ask for them. Among a pairing's several dishes `chooseCandidate` ranks each candidate, scored with its own sides brought, by hard score, then
  the candidate's own `dish` limits it overrides (`ownRulesOverridden`: its days, meals and never-auto, which give way to a unit member),
  then the `frequency` limits it breaks as a freed pick, then soft score. `broughtScore` returns these as separate components
  (`BroughtScore { hard, overrides, limits, soft }`), compared in that order by `compareBrought`, not folded into one weighted sum; ties go to the lowest weighted use `(times planned + o) × 2^w`, where `w` is the weight of the prefer rules that
  give way to a brought dish (`yieldedPreferWeight`; by default frequent −1, rare +1, and "sides only when a rule asks" +2 on every
  side) less the lowest such weight among the candidates, so a weight they all share changes nothing (at most 4), and `o` a per-candidate offset in [0, 1) drawn from a separate
  stream seeded by the solve's seed (0.5 in the meal picker), then rotation (each meal starts from a different candidate, which in
  practice only matters in the meal picker). Unit members stay while their base does; asked-for sides
  are free, and polish may drop one.
- **Conflicts.** Where stored data holds two Always curries (or subzis) for one base, the rule with the lower id makes the unit
  and the other is reported once as a soft problem; it never blocks the base. A pinned or held-empty part keeps the pin, and
  the missing pairing is reported as "replaced by your pick".
- **Around the planner.** `PlanningOutcome.paired` (`pairedSides` in `src/services/plan-generation.ts`) lists each meal's
  paired sides with the candidates and the rule that brought them (`SlotPair`, `PairedSide`; `bringsWith` returns `{ wants }`), and the plan board labels such a side "with <base>", also on a reloaded plan. The meal picker
  (`slotConflicts`) places a candidate base with its unit before counting problems. `explain_plan_slot` reports paired sides, naming the bringing rule in `pairedWith.how` ("Idiyappam comes with Kerala Stew (Veg)",
  "Sambar is served with Pongal"), and never gives a missing pairing as the reason a base is left out; the prompt tells the assistant to give only reasons a tool returned.

## Leftovers

"Again" on a dish of the board plans it for a later meal of the same week. That meal's slot lists it in `parts` and in `leftovers` (dish id to the
meal it was cooked for). `src/services/leftovers.ts` holds the logic, pure:

- `heldByLeftovers`: planning again keeps every leftover and the dish it comes from. `pinsFromLocks` and `pinsForMeal` pin them with the
  locks, but they are never stored as locks, and a leftover has no lock of its own.
- `settleLeftovers`: every change to a plan goes through it. A leftover whose dish left its meal is dropped; when the meal it was cooked for lost the dish
  (swapped out, or skipped), the next meal with it becomes the one it is cooked for.
- `laterMeals`: where a dish may go and what it would replace; the sheet shows it and `haveAgain` in the store enforces it.

A caller that plans from a stored plan passes what the plan keeps: `keptChoices` (`pins.ts`) for a whole week. A plan is judged with its leftovers known.

## Shopping list

`/shopping` lists what the week shown on the plan board needs (the store's `currentWeekStart`), read from
`saved_plans`. The list is never stored: `buildShoppingList`
(`src/services/shopping-list.ts`, pure) works it out from the plan, the dishes' `ingredients` and two tables added in Dexie v31.

- `ingredients` (`key`, `name`, `group`): the shop group of an ingredient. Groups are the fixed list `SHOP_GROUPS`; an ingredient
  without a row is under Other, and `staples` ("Usually at home") is shown apart, collapsed. Moving a line writes its row.
- `shopping_lists` (by `week_start`): the keys ticked and the lines the person added. A tick belongs to the ingredient, so it
  survives planning the week again.

Names compare by `ingredientKey` (`src/lib/ingredients.ts`: case and spaces ignored). A skipped meal is ignored, and a dish in a
slot's `leftovers` is not counted for that meal. A planned dish without ingredients is named, with a link to its form. The
starting ingredients are data in `src/db/starter-ingredients.ts`, given by the Indian cuisine and by the v31 upgrade through
`withStarterIngredients`: only to a dish that has none and still has a starter dish's name.

## Snapshot, backup and restore (`src/services/snapshot.ts`)

Everything stored can be taken as one **snapshot**, a plain JSON value that knows nothing of files or the interface:

| Field | Holds |
|---|---|
| `format` | always `food-planner-snapshot` |
| `formatVersion` | the shape of this envelope (1); table changes do not raise it |
| `databaseVersion` | the Dexie version the rows are stored at |
| `createdAt` | ISO time it was taken |
| `tables` | every table of the Dexie schema, by name, with its rows (read in one transaction) |

- `takeSnapshot()` reads it. `parseSnapshot(text)` reads one from text, with the size limit. `checkSnapshot(value)` checks one from
  outside and returns it at today's version, touching nothing stored. `restoreSnapshot(value)` checks, then replaces every table
  in one transaction: it fully succeeds or changes nothing. The envelope and its checks are in `snapshot-format.ts`, which the
  server uses too. A refusal is a `SnapshotError` with a `reason` and a plain message.
- **Older versions.** `db` is a `VersionedDexie` (`src/db/versioned-dexie.ts`): it remembers the versions declared on it and can
  declare them on a copy. `checkSnapshot` loads the rows into a temporary `FoodPlannerDB-restore` at the snapshot's version and
  opens it at today's, so the upgrades in `client.ts` are the only ones. An upgrade must therefore use only its `tx`.
- **A new table** is in the snapshot with no change here, so do not store in Dexie what belongs to one device or is secret (a sync
  revision, a key). Add a schema for its rows to `src/db/row-schemas.ts` if the app cannot run with a malformed one, and change
  a schema there when an upgrade changes a row's shape. Rule specs are not checked: planning names and skips a bad one.
- **Backup files** (`src/services/backup.ts`) are a snapshot saved from `/settings` (`BackupSection`). The date of the last backup is
  in `localStorage`; without one, and without an account, `SettingsLink` shows a dot once a week is planned. Saving or restoring asks the browser to keep the data.
- **After a restore** call `announceRestored()` (`src/services/restored.ts`): every open tab reloads, which also drops a plan still
  being generated or an open form that would write old data back.
- `/settings` is a list of section components, each inside `SettingsSection`, whose `id` a link can go to (`/settings#backup`, from setup's first step).
- **Known limit.** IndexedDB does not tell its next id. On another browser a new dish can get the id of the newest dish deleted
  before the snapshot, and a past week that still names that dish would show the new one.

## Accounts, sync and the share link (`src/server`, `src/services/sync.ts`)

An account is optional. It adds one stored copy of the planner (the snapshot above) and a read-only link. Without one the app
makes no request about accounts.

- **Server.** Better Auth (email and password) over Drizzle and Postgres. `auth.ts` has the settings; its route opens only the
  endpoints in `OPEN` (not its own `verify-email` and `send-verification-email`), under the name it checked, and sets the caller's address itself. Passwords are hashed in `password.ts` (scrypt at an
  OWASP setting, the cost kept with each hash). Every other account route runs in `handle`, takes the account id from
  `requireAccount` (never from the request), and calls `requireSameOrigin` before a change. `log.ts` logs the kind of error and
  where, never its message: a database error quotes the values, which are people's plans and share tokens.
- **Email proves the address** (`account-links.ts`). A password is only ever set through a link sent to the mailbox: sign-up takes an
  email, stores a random password nobody has seen, and sends the same single-use link as "Forgot password?" (Better Auth's reset token,
  kept hashed). So signing up with somebody else's address gives nothing. Do not let sign-up take a password: whoever reads
  the email would confirm a password they did not choose. The link is `/set-password#token=…`; what follows `#` never reaches a server or a log,
  and only the button on the page uses it. Setting a password confirms the address, ends every session and all other links.
  A session or a password change rests on the password it was checked against (`passwordHash` in `auth.ts`) and is refused when that was replaced meanwhile.
- **Nothing tells whether an address has an account.** The route writes its own answers for sign-up and reset, `even-time.ts` lets them (and
  sign-in) leave on the half second, limits count every request, and a reset's email goes out after the answer (`after`), so its failure is only
  logged. Sign-up always sends one email, so it waits and says when that failed.
- **Sending** is `email.ts`: Resend over `fetch` in production, `.data/outbox` in development, memory in tests. `email-limits.ts` counts per
  mailbox and per day in total (`email_count`); per caller is Better Auth's. Words are in `account-emails.ts`, which escapes everything.
- **Weak passwords** (`weak-password.ts`, server only) are refused by zxcvbn's score, with the email as known words.
- **Limits on guessing.** Better Auth counts tries per address and endpoint; `sign-in-limit.ts` also counts sign-ins per account, 100 an
  hour, with browsers that signed in to it before (a signed cookie) counted apart, so a stranger cannot lock the owner out.
  Per-address limits rely on `x-forwarded-for`, so the app must run behind a proxy that sets it. See `docs/security-audit.md`.
- **Database.** `db/client.ts` holds one database a process: `pg` in production, PGlite in development (opened by
  `src/instrumentation.ts`) and tests (`src/test/accounts-server.ts`), with the same `drizzle/` migrations. Everything about an
  account hangs on its `user` row and is deleted with it. `planner_snapshot.data` is text, not `jsonb`, which reorders keys.
- **Saving** names the revision the copy was made from and is one conditional statement, so an older copy never replaces a newer
  one: the answer is 409. A save also has an id, so a browser whose reply was lost knows the copy as its own.
- **The browser** (`sync.ts`) compares a fingerprint of all rows with the one at the last sync. Only here changed: upload. Only there:
  `restoreSnapshot` with `replacing`, then every tab reloads. Both: a `Choice`, and nothing is written until the person picks.
  Equal rows are never a choice. Do not add a "dirty" flag; the rows are the truth. Everything runs under one browser-wide lock.
- **When** (`sync-runner.ts`): on opening, on return, on coming online, and 3 s after a change; never by the clock, as the free database
  sleeps when nobody asks. A copy is loaded by itself only when the page is unused or the board is at rest; otherwise "Load them".
- **An untouched starting library** (`starting-library.ts`) is replaced without asking and never uploaded. `app_state` and `notices` do
  not count as work.
- **Sync state** (account, revision, fingerprint) is in `localStorage` (`sync-account.ts`). After signing out it is kept aside, so the
  same account carries on, and another account is asked before it takes this planner. The same after deleting the account.
  Deleting the planner from the browser also deletes the Gemini key.
- **The shared page** (`/share/[token]`) is rendered on the server from `shared-plan.ts`, the only place that decides what leaves a
  planner. `AppFrame` gives it no menu and does not open the database. "This week" is in the time zone the link was made in.
- **Limits.** A copy is at most 4 MB both ways, for serverless hosts. The starting library with three weeks is 47 KB, about 8 KB as stored.

## Rule case library (`src/rule-cases`)

Design: `docs/superpowers/specs/2026-11-08-rule-cases-design.md`. A catalogue of situations, each with its dishes, rules
(built the way the app stores them, with the default rules unless a case turns them off), optional pins, and plain-sentence
expectations checked over 8 planned weeks (seeds 1–8). Groups: Pairings, Days and meals, Variety, Locks and picks, Extras
(`src/rule-cases/cases`). It covers the rule engine and planner only, no UI.

- Cases use their own test library (`library.ts`), never the seed library or user data.
- Runs use a fixed iteration budget (`run.ts`: the same `searchBudget` as the app, with no time limit), so results do not depend on machine speed.
- A case about `leftovers` keeps its pins when its subject is taken away, so it fails unless a leftover differs from planning the dish twice.
- A case's `rules`, `pins` and `without` (default rules by `default_key`) are what it is about; supporting rules go in
  `given`. `rule-cases.test.ts` plans every case without its subject (`failsWithoutSubject` in `run.ts`) and fails it if all
  its expectations still pass, since such a case proves nothing.
- Cases run with `npm test`; `npm run rule-cases` also writes the standalone `rule-cases-report.html` from the same run.
  The report is not part of the app (no route, no import from app UI).

## Rules assistant (`src/assistant`)

An optional chat panel opened from the nav ("Ask assistant"), off until it is switched on in `/settings`. It answers questions about rules and the
current plan, and drafts rules and dishes from plain words. It runs entirely in the browser and calls
Gemini directly with the user's own key; there is no server route.

- `limits.ts`: caps (input length, tool calls, output tokens, history turns, list size) and a client-side rate limiter.
- `key-store.ts`: the Gemini key in `localStorage`, tolerant of blocked storage.
- `setting.ts`: whether the assistant is on, in `localStorage`. With no choice stored it is on only when a key is stored.
- `gemini.ts`: streaming `fetch` client (no SDK), the key sent in a header, and the `GEMINI_MODEL` constant.
- `retrieve.ts`: step 1, a local no-LLM slice of the library and rules relevant to the message.
- `prompt.ts`: constant system prompt, the `<data>` wrapper for untrusted text, and a cheap off-topic shortcut.
- `tools.ts` / `types.ts`: the closed tool set (declarations plus a never-throwing, Zod-validated dispatcher) and shared shapes.
- `compare.ts`: the assistant's before-and-after sample week; a thin wrapper over `compareRuleSets` in `src/services/compare-rules.ts`, which the dish form's link preview also uses.
- `agent.ts`: the loop that ties these together and emits text, draft and comparison events.
- `src/components/assistant`: `AssistantPanel`, `KeyPrompt`, `ComparisonView`, `DraftSheets`. Supporting
  pieces: `src/services/pins.ts` (locks to pins), `explainPlan` in `plan-generation.ts`, and a `draft` prop on `ComponentForm`.

**Data flow.** Step 1 builds a small slice locally (matched dishes, the rules that reference them,
a compact library summary, the discussed plan and its problems). Step 2 sends the slice and question to
Gemini, which may call read-only tools (`search_dishes`, `get_rule`, `list_rules`, `get_plan` for the
week's dish names, `explain_rule` for whether a rule is active and where the plan breaks it, `explain_plan_slot` for one slot's dishes and problems, optionally checking which rules a
named dish would break there, and `simulate_with_rule` for the comparison below) and two draft tools
(`propose_rule`, `propose_dish`, `propose_pairing`; ten tools in all) that only validate and return a draft. A rule spec travels as JSON text; `propose_rule` and `simulate_with_rule` refuse an owned-only template (`comes_with`) and point the model at `links` on `propose_pairing` or `propose_dish`. `propose_dish` and `propose_pairing` take one `links` argument, by part (see Stage 3b): the links a new dish is saved with, or new links for a dish that
already exists. "Review pairing" opens that dish's form in edit mode with the draft merged over its stored links, and saving
writes only the new link. Rule and link drafts name parts and categories by id; dish drafts keep the old fields until Stage 4.
Each question makes at most 5 requests to Gemini (the last one without tools, so it must answer); the prompt
tells the model to answer from the slice when it can and to batch its tool calls into one step.
If the plan store has not loaded yet (the Rules page opened directly), the panel loads the stored plan first. A rule draft opens in
the existing `RuleEditor` sheet, a dish draft in the existing `ComponentForm` (a pairing draft in edit mode); nothing is saved except
through their own Save button.

**Comparison.** For a rule draft the app plans the current week twice with the same seed and the same
pins (locked slots), once with the current rules and once with the draft added, locally in the planning
worker. The diff is computed in code; Gemini only words the summary. Adding a rule can reshuffle
unrelated slots, so changes outside the rule's matcher are described as reshuffled.

**Guardrails.** A fixed system prompt that refuses anything off rules, dishes and plans; only the
declared tools exist, and unknown tool names are rejected; arguments are validated and ids must exist;
no tool writes to the database; names from user data reach the model inside delimited data blocks that
it is told never to obey; message length, tool calls, output tokens, history and request rate are
capped; chat text is rendered as plain text. The limit is honest: this is client-side code with the
user's own key, so it stops drift, accidental misuse and prompt injection, not someone editing the page.

**Key storage.** The key sits in `localStorage` in plain text, and the panel says so, along with the fact
that relevant library data (names, ids, short descriptions, capped) goes to Google with each question.

**Known limits.** History is text-only (tool calls and results are not replayed on later turns), and
is kept in memory for the open panel. `GEMINI_MODEL` in `gemini.ts` has not been checked against
Google's live model list; a 404 shows "The Gemini model isn't available to this key.", and then it needs
updating. Replies are capped at 2048 output tokens; a turn that ends with no text and no draft shows a
short notice instead of an empty reply.
