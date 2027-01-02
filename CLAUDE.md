@AGENTS.md

## What this is

A personal weekly Indian meal planner. Local-first: the working copy of all data lives in the browser (Dexie / IndexedDB). An
optional account syncs it as one snapshot (`src/services/sync.ts`, `src/server`, Postgres). Every server route goes through
`src/server/request-guard.ts`. Read `docs/architecture.md` before changing the planner, rules or the database.

- `src/planner` — constraint planner: rules score a whole week, a seeded search (`rng.ts`) looks for the best plan.
  Score is lexicographic: any hard violation outweighs every soft cost.
- `src/rules` — rules are data (templates compiled to constraints), not code paths in the generator.
- `src/db` — Dexie schema, versioned upgrades, seed library.
- `src/services` — DB access and plan generation (runs in a worker). `src/stores` — Zustand plan store.
- `src/assistant` — Gemini-backed rules assistant; its tools only validate and return drafts, never write.
- `src/rule-cases` — rule-engine case library and HTML report (rule engine only, no UI cases).

## Vocabulary

- A **meal** is a **base** plus optional **curry**, **subzi** and **extras**. "Dish" = any component.
  Underneath, a meal is one dish of the first **part** plus dishes in each lower part; the starting parts Base, Curry, Subzi, Extras
  (deletable like any part) are today's base, curry, subzi and extras. Two cap rules ("At most one Curry/Subzi per meal") replace the built-in one-curry/one-subzi.
- **Served with**: a link a dish owns that adds it whenever a dish of a higher part is in the meal. Served with the first part is how a side is added to a base.
- **Comes with**: a link a dish owns that brings a dish of a lower part into its meal. Links are always modelled top to bottom.
- **Owned rule**: a rule belonging to a dish, edited on that dish's form, not listed on the Rules page.
- **Strength** words come only from `STRENGTH_WORDS` in `src/rules/levels.ts`: Always (`must`), Usually, Often, Sometimes.
  Prefer/avoid weights use `LEVELS`: Slightly, Moderately, Strongly. Don't invent other wording.
- **Locks** are per dish, not per part: a plan stores `parts: Record<partId, dishId[]>` and locks `Record<MealKey, dishId[]>`.
  A part with a locked dish is pinned to exactly its locked dishes. Only cap rules limit how many dishes a part holds.
- **Default rules** (`src/rules/defaults.ts`) sit below the user's own rules; "gives way" means a softer rule yields to a firmer one.

## Colour

Read `docs/design-system.md` before adding a colour. Components name what a colour means (`bg-lunch`, `<Alert variant="warning">`),
never a palette shade or a hex value; `src/app/design-tokens.test.ts` fails on those, and on a pair too faint to read.

## Pages and components

Build a page from `src/components/templates`, its blocks from `src/components/patterns`, and the rest from `src/components/ui`.
`docs/design-system.md` lists them. Add to these rather than repeating markup in a screen.

## Commands

- `npm test` — all tests. One file: `npx vitest run src/path/file.test.ts`.
- `npm run typecheck` — makes the route types (`next typegen`), which plain `tsc` fails without on a fresh checkout, then runs `tsc --noEmit`.
- `npm run lint`
- `npm run db:generate` — writes a migration after a change to `src/server/db/schema.ts`; `npm run db:migrate` applies them in production.
- `npm run rule-cases` — runs the rule case library and writes `rule-cases-report.html`.

Work is done when tests, typecheck and lint all pass. Planner or rule changes must also pass `npm run rule-cases`.

## Planner and rule cases

- **Every edge case found in the rules or the planner becomes a rule case.** When debugging one, add a case to
  `src/rule-cases/cases/` (the matching group file) that reproduces it from stored-style rules, see it fail, then fix.
  Its `why` names the bug. If the shared test library (`src/rule-cases/library.ts`) lacks a dish the situation needs, add
  it there when other cases could use it (and update the dish count in `run.test.ts`), or as a case-only dish (`dishes`,
  ids from 900). Planner-internal unit tests may
  be added too, but they do not replace the case.
- Every rule case must fail without its subject (its `rules`, `pins` and `without` defaults); supporting rules go in
  `given`. `rule-cases.test.ts` enforces this.
- Keep the planner deterministic for a given seed; tests rely on it.
- Bounds on the search are deliberate (e.g. the repair loop is bounded by `REPAIR_ROUNDS`, not the time limit).
  Don't change a bound without a test for both sides of it.

## Forms over stored data

- **Never save what the user did not change.** A form that edits stored rules writes only the fields that differ from what
  it showed when it opened (a baseline such as `linksBase` or `settingsBase` in `ComponentForm`). A save with no edits writes
  nothing. A wrong starting value must not be able to delete stored data.
- **Prefer "edited value ?? stored value" over copying loaded data into state.** Keep the edit as `null` until the user
  touches it and read the stored value live otherwise (as `links` and `served` do). Copy into state only when unavoidable,
  and then from the data as it is on the first render, not from an empty placeholder.
- **Test both load orders.** For any form or view that reads the shared library lookup, cover opening it before the data has
  loaded and after (render it under `LibraryLookupProvider` only once `useLibraryLookup().loaded` is true, as the library page
  does). Test that a save with no edits leaves stored rules unchanged.
- **Database upgrades are additive and tested.** Each Dexie version gets a test in `src/db/rule-migration.test.ts` that opens
  the previous version with realistic rows and checks the result.

## Planning docs

- `docs/superpowers/specs` and `docs/superpowers/plans` — current design and implementation plans (dated). Write new ones here.
- `.planning/` — GSD milestone roadmap and phases (v1.4: meal composition, login, plan sharing).

## Commits

`type(scope): what now happens, in plain English` — e.g. `fix(planner): a replaced dish takes the sides it brought with it`.
Types: `feat`, `fix`, `test`, `refactor`, `docs`. Scopes: `planner`, `rules`, `links`, `library`, `plan`, `picker`,
`assistant`, `rule-cases`, `db`.
