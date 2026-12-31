# Rule cleanup on delete Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deleting a part, dish, category, tag group or tag value rewrites or removes the rules that name it, and tells the person what changed.

**Architecture:** A pure `withoutReferences(spec, removed)` simplifies a rule spec; a service `cleanRules` applies it to every stored rule inside the delete's transaction; the five delete services call it. Three templates where "matches nothing" is not "does nothing" ask the person: delete the rule, or keep it switched off with the reference removed. A `rule-cleanup` notice reports the rest.

**Tech Stack:** Dexie/IndexedDB, Zod rule specs (`src/rules/templates.ts`), React, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-first-run-and-rule-cleanup-design.md` (Part 2). Runs in parallel with `2026-12-05-first-run-flag.md`; they share no source files.

## Global Constraints

- Own worktree and branch `feat/rule-cleanup-on-delete`, from the branch that holds this plan.
- No Dexie version change: `NoticeRecord.kind` gains `'rule-cleanup'` (type only).
- A rule that fails to parse is left alone (planning already skips and names it). Disabled rules are cleaned like enabled ones. `default_key` is kept on rewrites.
- A cleanup never makes the planner stricter than before: a rule that would forbid more, or can never be met, is deleted or kept switched off, never left enabled.
- Existing `deleteComponent` / `deleteCategory` link tests (`food-db.test.ts`, `category-db.test.ts`) must pass unchanged when their code moves behind `cleanRules`; if one expects different behaviour, keep the existing behaviour and note the ruling in the commit.
- Commits: `type(scope): what now happens, in plain English`, scope `rules`, `library` or `db`, ending with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Done = `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run rule-cases` (unchanged) pass.

## Review Focus

- A rule whose whole match collapses to "everything" through a dropped `not` or `neq` is deleted, not left applying to every dish.
- `comes_with.when` is `Record<part, ids[]>`: an emptied list or a deleted part key removes the rule (as `deleteComponent` does today).
- Deleting a part: stock defaults follow first (`syncStockDefaults`), then `cleanRules`, in one transaction; an edited default is cleaned like any rule.
- A tag group deletion removes every `"<group>:<value>"` reference of that group.
- A delete with no decision for an ambiguous rule defaults to deleting it.

---

### Task 1: Simplify a matcher without a removed reference

**Files:** Create `src/rules/without-references.ts`; test `src/rules/without-references.test.ts`.

**Interfaces:**
- Produces: `interface Removed { components?: number[]; parts?: number[]; categories?: number[]; tagGroups?: number[]; tags?: { group: number; value: number }[] }` and `withoutInMatcher(m: Matcher, removed: Removed): Matcher | 'nothing' | 'everything'`.

- [ ] **Step 1: Failing table test**, one row each: leaf `eq`/`in`/`has`/`hasAny` on a removed id loses it, and is `'nothing'` when no value is left; `hasAll` containing a removed value is `'nothing'`; `neq` on a removed value is `'everything'`; `all` with a `'nothing'` child is `'nothing'`; `all` drops `'everything'` children (and is `'everything'` when none are left); `any` drops `'nothing'` children (`'nothing'` when none are left) and is `'everything'` if any child is; `not('nothing')` is `'everything'`, `not('everything')` is `'nothing'`; a tag value `"g:v"` is matched by `tags` or by `tagGroups` containing `g`; fields other than `id`, `category`/`base_category_id`/`extra_category_id`, `part`, `tags` are untouched; a matcher with no removed reference comes back deep-equal.
- [ ] **Step 2: Run** `npx vitest run src/rules/without-references.test.ts` — fails (no module).
- [ ] **Step 3: Implement** `withoutInMatcher` (field-to-reference mapping as `matcherRefs` in `templates.ts`; reuse its field list rather than a second copy).
- [ ] **Step 4: Run** — pass. **Step 5: Commit** `feat(rules): a match can be rewritten without a deleted dish, part, category or tag`.

### Task 2: Rewrite a rule spec without a removed reference

**Files:** Modify `src/rules/without-references.ts`; test `src/rules/without-references.test.ts`.

**Interfaces:**
- Consumes: `withoutInMatcher`, `Removed`.
- Produces: `type Cleanup = { kind: 'same' } | { kind: 'rewritten'; spec: RuleSpecInput } | { kind: 'delete' } | { kind: 'ask'; spec: RuleSpecInput }` and `withoutReferences(spec: RuleSpec, removed: Removed): Cleanup`. `'ask'` carries the cleaned spec (what "Modify rule" keeps).

Per template (the rule is deleted when the match it depends on is `'nothing'` or `'everything'` after cleaning, except where noted):
- `exclude`, `limit`, `no_repeat`, `allowed_meals`, `allowed_days`, `prefer`: `match` cleaned; `'nothing'` or `'everything'` → delete. `no_repeat.parts` and `limit` caps for a deleted part (a `part` leaf in `match`) follow the same path.
- `avoid_with`: `match` or `with` `'nothing'`/`'everything'` → delete.
- `skip_when`: `when` → delete as above; `skip` loses removed parts, empty → delete.
- `require_with`: `when` → delete as above; `components` and `categories` lose removed ids; both empty → delete.
- `comes_with`: `match` → delete as above; `of` cleaned, `'nothing'` → delete; `when` loses ids, and an emptied list or a removed part key → delete.
- `require`, `only_allow`, `pairs_with`: clean the same way, but when the cleaned match is `'nothing'` (`require`), `parts` empties (`only_allow`) or `categories` empties (`pairs_with`) → `{ kind: 'ask', spec }` where `spec` has the references removed. Any other change → `rewritten`.
- No change at all → `same`.

- [ ] **Step 1: Failing table test**, one row per template per branch above, including a stock default (`defaultRules(parts)`) over a deleted part, and a cap rule (`capRules`) for a deleted part (→ delete).
- [ ] **Step 2: Run** — fails. **Step 3: Implement.** **Step 4: Run** — pass.
- [ ] **Step 5: Commit** `feat(rules): each rule type is rewritten, removed or flagged when what it names is deleted`.

### Task 3: Apply it to every stored rule

**Files:** Create `src/services/rule-cleanup.ts`; test `src/services/rule-cleanup.test.ts`; modify `src/db/client.ts` (`NoticeRecord.kind` adds `'rule-cleanup'`, optional `changed` list of `{ id; name; reason }`).

**Interfaces:**
- Consumes: `withoutReferences`, `Removed`, `parseSpec`.
- Produces: `previewCleanup(removed: Removed): Promise<{ ruleId: number; name: string }[]>` (the rules that would be `'ask'`); `cleanRules(removed: Removed, decisions?: Record<number, 'delete' | 'modify'>): Promise<{ changed: { id: number; name: string }[]; removed: { id: number; name: string }[]; switchedOff: { id: number; name: string }[] }>`. Both run inside a caller's transaction that includes `db.rules`, `db.parts`, `db.notices`. `cleanRules` writes only rules that changed, writes the `rule-cleanup` notice (id `'rule-cleanup'`, accumulates entries, sets `dismissed: false`) only when something changed, and never touches a rule that does not parse. `'ask'` with no decision, or `'delete'`, deletes; `'modify'` writes the cleaned spec with `enabled: false`.

- [ ] **Step 1: Failing tests** on stored-style rules: rewritten rule keeps `id`, `name`, `enabled`, `default_key`; deleted rule is gone; an unparsable rule is untouched; a disabled rule is cleaned; `previewCleanup` lists exactly the ask rules; each decision gives the expected stored rule; the notice accumulates across two calls and is un-dismissed by the second; nothing changed → no notice write.
- [ ] **Step 2: Run** — fails. **Step 3: Implement.** **Step 4: Run** — pass.
- [ ] **Step 5: Commit** `feat(rules): stored rules are cleaned of deleted references in one place`.

### Task 4: The five deletes use it

**Files:** Modify `src/services/food-db.ts` (`deleteComponent`), `src/services/category-db.ts` (`deleteCategory`), `src/services/parts-edit.ts` (`deletePart`), `src/services/tag-groups-db.ts` (`deleteTagGroup`, `deleteTagValue`; `inTransaction` adds `db.rules` and `db.notices`); tests in each service's test file.

**Interfaces:**
- Consumes: `cleanRules`, `previewCleanup`.
- Produces: each delete takes an optional trailing `decisions` argument and returns the `cleanRules` result (void deletes now return it); each exports or shares a `preview…` call that returns `previewCleanup` for what it would remove (`deleteComponent` → `{ components: [id] }`, `deletePart` → `{ parts: [id] }`, `deleteCategory` → `{ categories: [id] }`, `deleteTagGroup` → `{ tagGroups: [id] }`, `deleteTagValue` → `{ tags: [{ group, value }] }`).

- [ ] **Step 1: Failing tests** per delete: a shared rule naming the thing is rewritten or removed; owned links behave as before (the existing tests); `deletePart` runs cleanup after `syncStockDefaults` (an edited default over the part is cleaned, an unedited one is rewritten by sync); an ask rule honours `decisions`.
- [ ] **Step 2: Run** `npx vitest run src/services` — fails. **Step 3: Implement**; replace the hand-written link code in `deleteComponent` and `deleteCategory` with the shared call and keep their tests green. **Step 4: Run** `npx vitest run src/services src/db` — pass.
- [ ] **Step 5: Commit** `feat(library): deleting a part, dish, category or tag cleans the rules that named it`.

### Task 5: Ask before an ambiguous rule, say what changed after

**Files:** Create `src/components/library/RuleCleanupNotice.tsx`, `src/components/library/RuleDecision.tsx`; modify `PartsManager.tsx`, `DeleteConfirmStrip.tsx`, `CategoryManager.tsx`, `TagGroupsManager.tsx`, `src/components/rules/RuleList.tsx`, the Library page; tests beside each.

**Interfaces:**
- Consumes: the preview calls and `decisions` argument (Task 4); the `rule-cleanup` notice.

- [ ] **Step 1: Failing tests:** (a) each delete confirmation, when its preview returns rules, lists them each with "Delete rule" (default) or "Modify rule" and passes the choices as `decisions`; with no ambiguous rules no extra UI shows; (b) `RuleCleanupNotice` shows "N rules changed, M removed, K switched off" with the rule names expandable and links to `/rules#rule-<id>`, dismisses via `db.notices`, and renders nothing when dismissed or absent; (c) it appears on the Library page and the Rules page; (d) rendered before and after the library loads (render under `LibraryLookupProvider` once `useLibraryLookup().loaded` is true).
- [ ] **Step 2: Run** — fails. **Step 3: Implement**, following each manager's existing confirm and error handling. **Step 4: Run** `npx vitest run src/components` — pass.
- [ ] **Step 5: Commit** `feat(library): a delete asks what to do with rules it would break and says what changed`.

### Task 6: Notes and full check

**Files:** Modify `docs/architecture.md`.

- [ ] **Step 1:** document the cleanup table, the three ask templates, the notice, and that the owned-link code now lives in `cleanRules`.
- [ ] **Step 2: Run** `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run rule-cases`.
- [ ] **Step 3: Commit** `docs(rules): the architecture notes describe rule cleanup on delete`.
