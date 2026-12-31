# MVP launch plan

Goal: a new household gets a good first week in minutes, can shop and cook from it, and does not lose it.
First audience: Indian households planning a week at home. First cut: the smallest version of each feature that is
honest and works end to end. Integration branch: `feat/mvp` (current main plus the first-run flag and rule cleanup).

## Tracks

| Track | Branch | Delivers | Starts |
|---|---|---|---|
| A Planner | `mvp/planner` | The planner stops missing valid weeks (S39, S30, S5); a meal can be skipped, once or every week | Wave 1 |
| B Setup | `mvp/setup` | A few questions create the first rules and the first week | Wave 1 |
| C Backup | `mvp/backup` | Save all data to a file and restore it; one versioned snapshot format | Wave 1 |
| D Basics | `mvp/basics` | Safe image export, error handling and reporting, privacy page, assistant off by default | Wave 1 |
| F Shopping | `mvp/shopping` | Ingredients on dishes, a weekly shopping list | Wave 1 |
| G Leftovers | `mvp/leftovers` | A dish cooked once can be planned for a later meal | After A |
| E Accounts | `mvp/accounts` | Sign up, sign in, sync the snapshot, delete the account, then a live read-only share link | After C |
| H Release check | `feat/mvp` | Whole flow on a phone-sized screen, independent review, fixes | Last |

## Shared agreements

- **Stored plan.** `PlanSlot.skipped` and `PlanSlot.leftovers` (`src/types/plan.ts`) are optional, so old plans need no
  upgrade. A skipped meal has empty parts. A leftover dish is also listed in `parts`.
- **Ingredients.** `ComponentRecord.ingredients`: names only, no amounts.
- **Setup.** `AppStateRecord.setup`: only a library just created is `pending`; an existing one never sees setup unasked.
- **Dexie versions.** v31 belongs to F, v32 to A, v33 to E. A track that needs no upgrade leaves its number unused and
  says so. Each version is additive and gets a test in `src/db/rule-migration.test.ts`.
- **Snapshot.** C owns `src/services/snapshot.ts`. It reads the tables from the Dexie schema, not a hand-written list,
  so later tables are covered. E syncs this same snapshot.
- **Pages.** `/setup` B, `/shopping` F, `/settings` C (D and E add their own section component), `/privacy` D.
- **Rules are data.** Setup and skipping go through stored rules or stored plan fields, never special cases by name.

## Accounts, the first cut

Better Auth with email and password, Drizzle, and Postgres: PGlite in development and tests (no server to install), a
hosted Postgres by environment variable in production. The aim is free hosting, with Neon's free plan as the target; a free
host has no disk of its own, which rules out a SQLite file, and Postgres can move between hosts. No polling, so the database
can sleep, and a synced copy stays under 4 MB, which free functions accept. The browser copy stays the working copy and the app works without an account. The
server keeps one snapshot per account with a revision number; a save against an old revision is refused and the person
chooses which copy to keep. No merging of two copies. An account is confirmed, and a forgotten password replaced, through a
link sent by email (Resend); see `2026-12-31-mvp-email.md`.

## Not in the MVP

Ingredient amounts, calorie tracking, a native app, social features, a fourth meal, rules with dates, rules reading
earlier weeks, several people editing one plan.

## For the owner to do

None of this is done yet; the steps are in the README. The launch can be in two stages, and nobody loses a planner in between.

**Stage 1: the planner alone, no domain needed** (README, "Put it online without accounts")

- [ ] Fill in the name, contact and hosting company in `src/app/privacy/operator.ts` and review the privacy text. Until then the
  public page shows highlighted placeholders.
- [ ] Create the Vercel project (Hobby), set `NEXT_PUBLIC_ACCOUNTS` to `off`, and deploy.
- [ ] Try the whole flow on a real iPhone and a real Android phone. So far it was walked in Chrome, and in the engines of Safari
  (at iPhone size) and Firefox. Not seen anywhere: the real share sheet, copying to the clipboard, and adding the app to the home screen.

**Stage 2: accounts, sync and share links** (README, "Put it online: Vercel and Neon" and "Email: Resend")

- [ ] Have a domain of your own, add it at Resend (Free) with its DNS records and DMARC, and make a send-only key limited to it.
  Without a domain Resend delivers only to your own address, so nobody else can make an account.
- [ ] Create the Neon project (Free) and run `npm run db:migrate` against its direct address. Fill in the database company.
- [ ] In Vercel, choose the region next to the database, set `DATABASE_URL` (pooled), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`,
  `RESEND_API_KEY` and `EMAIL_FROM` for Production, remove `NEXT_PUBLIC_ACCOUNTS`, and deploy again.
- [ ] Sign up and use "Forgot password?" with addresses at two mail companies, and look whether the emails land in spam. No email was
  really sent while building.
- [ ] Before opening it widely, decide on finding 18 in `docs/security-audit.md`: a stranger can use up the email limits and stop
  sign-ups and password resets for a day. A challenge such as Turnstile, or a paid email plan, prevents it.

Hosting is Vercel Hobby because the app is free and has no ads; its terms allow only personal, non-commercial use. Before
charging or showing ads, move to Netlify's free plan or pay for Vercel Pro, so nothing may depend on one host alone.

## Done means

Every track: tests, `npm run typecheck` and `npm run lint` pass; planner and rule changes also pass `npm run rule-cases`;
UI is checked in a real browser at 390 px and at desktop width. Release: a new person goes from first visit to a planned
week, a shopping list, a backup and a shared link on a phone-sized screen.
