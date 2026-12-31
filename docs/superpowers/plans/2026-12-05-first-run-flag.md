# First-run flag Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Anything the user deletes stays deleted: "new library" is decided by a stored first-run flag, never by the library being empty.

**Architecture:** A one-row `app_state` table (Dexie v30) holds `initialised`. `ensurePartsAndTagGroups` only reads the flag; the seed transaction sets it as its last write. The upgrade marks libraries that already have a part or a dish.

**Tech Stack:** Dexie/IndexedDB, Zustand, Vitest, Next.js (read `node_modules/next/dist/docs/` before touching pages).

**Spec:** `docs/superpowers/specs/2026-12-05-first-run-and-rule-cleanup-design.md` (Part 1). Runs in parallel with `2026-12-05-rule-cleanup-on-delete.md`; they share no source files.

## Global Constraints

- Own worktree and branch `feat/first-run-flag`, from the branch that holds this plan.
- Database upgrades are additive and tested: v30 gets a test in `src/db/rule-migration.test.ts` that opens v29 with realistic rows.
- Never write what the user did not change; the upgrade writes only the `app_state` row.
- `ensurePartsAndTagGroups` and `loadConvertLookup` are called only from `src/db/seed.tsx`; no upgrade below v30 may call them (`app_state` does not exist there).
- Commits: `type(scope): what now happens, in plain English`, scope `db` or `plan`, ending with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Done = `npm test`, `npx tsc --noEmit`, `npm run lint`, and `npm run rule-cases` (unchanged) pass.

## Review Focus

- A library with parts but no dishes while started must not be re-seeded (today `seed` re-seeds it).
- A library with dishes and no parts upgrades as started and stays without parts.
- React runs effects twice in development: two overlapping `runSeed` calls create the starting data once.
- A truly new library (no parts, no dishes, v29 or earlier) is still seeded after the upgrade.
- Deleting every part and dish, then reopening the database, recreates nothing.

---

### Task 1: The `app_state` table and its v30 upgrade

**Files:** Create `src/db/app-state.ts`; modify `src/db/client.ts` (table on `db`, `db.version(30)` after v29); test `src/db/rule-migration.test.ts`.

**Interfaces:**
- Produces: `db.app_state: EntityTable<AppStateRecord, 'id'>`, `AppStateRecord = { id: 'app'; initialised: boolean }`; `isInitialised(): Promise<boolean>` and `markInitialised(): Promise<void>`, both run inside a caller's transaction that includes `db.app_state`.

- [ ] **Step 1: Failing tests** in the file's existing v29-opening style: (a) one part, no dishes → `initialised: true`; (b) one dish, no parts → `true`; (c) neither → no `app` row; (d) the upgrade writes to no other table.
- [ ] **Step 2: Run** `npx vitest run src/db/rule-migration.test.ts` — new tests fail.
- [ ] **Step 3: Implement** v30: v29's stores plus `app_state: 'id'`; the upgrade counts `parts` and `components` and adds `{ id: 'app', initialised: true }` only when either is above zero.
- [ ] **Step 4: Run** `npx vitest run src/db` — pass.
- [ ] **Step 5: Commit** `feat(db): a library that has been used is marked as started (Dexie v30)`.

### Task 2: Starting data is created only while the flag is unset

**Files:** Modify `src/db/parts-store.ts` (`ensurePartsAndTagGroups`, its doc comment), `src/db/seed.tsx` (`seed`; `runSeed`'s transaction adds `db.app_state`); tests `src/db/seed.test.ts`, `src/services/parts-edit.test.ts`, and every test file that resets named tables.

**Interfaces:**
- Consumes: `isInitialised`, `markInitialised` (Task 1).
- Produces: `ensurePartsAndTagGroups` keeps its signature and creates starting parts (and tag groups when there are none) only when `!(await isInitialised())`; it never writes the flag. `seed` returns at once when the library is already initialised, and calls `markInitialised()` as its last write.

- [ ] **Step 1: Failing tests** in `seed.test.ts`: (a) seed an empty database, delete every dish and part, call `runSeed()` again: parts, tag groups, dishes and rules stay empty; (b) parts and no dishes with `initialised: true` is not re-seeded; (c) a fresh database seeds exactly as before and ends initialised; (d) two overlapping `runSeed()` calls create one set of starting parts.
- [ ] **Step 2: Run** `npx vitest run src/db/seed.test.ts` — (a) and (b) fail.
- [ ] **Step 3: Implement** the gate. Update the `parts-store.ts` comment that says an emptied library "is new again".
- [ ] **Step 4: Test isolation.** `grep -rn "\.clear()" src --include='*.test.*'`: tests that reset only named tables must also clear `db.app_state`, or a started flag leaks into the next test (`db.tables.map(t => t.clear())` already covers it). Fix each; do not special-case the gate.
- [ ] **Step 5: Run** `npx vitest run src/db src/services src/stores src/components` — pass.
- [ ] **Step 6: Commit** `fix(db): starting parts, tags and dishes are created once and never come back after a delete`.

### Task 3: A library with no parts says so instead of failing

**Files:** Modify `src/components/plan/PlanBoard.tsx` and whatever supplies it parts (find it: plan store or live query); possibly `src/services/plan-generation.ts`. Test `src/components/plan/PlanBoard.test.tsx`, `src/services/plan-generation.test.ts`.

- [ ] **Step 1: Failing tests:** (a) `planFromData` with `parts: []` returns an outcome (empty week) without throwing; (b) `PlanBoard` with no parts shows "Add a part to start planning" and a link to `/library`; (c) with parts nothing changes; (d) before the library has loaded no empty-state text shows.
- [ ] **Step 2: Run** the two files; if (a) already passes keep it as the pin.
- [ ] **Step 3: Implement** the empty state, and a guard in `planFromData` only if (a) failed. A change under `src/planner` or `plan-generation` is a planner change: `npm run rule-cases` must pass and the weeks snapshot must not move. Render the Library and Parts pages with no parts and no dishes; fix only what throws.
- [ ] **Step 4: Run** `npx vitest run src/components src/services` and `npm run rule-cases` — pass.
- [ ] **Step 5: Commit** `feat(plan): a library with no parts says to add one instead of failing`.

### Task 4: Deleted things stay deleted, and the notes say so

**Files:** Test `src/db/seed.test.ts`; modify `docs/architecture.md`.

- [ ] **Step 1: Test:** seed, then `deleteComponent` every dish, `deletePart` every part, `deleteTagGroup` every group; `db.close(); await db.open()`; run `runSeed()` and `loadPlanningInput()`: parts, tag groups, categories, dishes and rules are all empty.
- [ ] **Step 2: Run** it — expect pass; a failure names the missed path.
- [ ] **Step 3: Docs:** the flag, the v30 rule, and that emptiness no longer means new.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run rule-cases`.
- [ ] **Step 5: Commit** `test(db): deleting everything leaves it deleted after a reload`, then `docs(db): the architecture notes describe the first-run flag`.
- [ ] **Step 6 (after the cleanup branch merges):** run Step 1's test on the combined result.
