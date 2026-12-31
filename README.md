# Food Planner

Plans a week of Indian meals for a household: breakfast, lunch and dinner for seven days, from your own dishes and your
own rules.

- **Library.** Dishes grouped into parts (Base, Curry, Subzi and Extras to start with), with categories and tags. A dish can say
  what it is served with or comes with.
- **Rules.** Plain statements such as "Rice-based: lunch only" or "at most one Curry per meal", from Always down to Sometimes.
- **Plan.** A week that follows the rules as well as it can and says where it could not. Lock what you like, swap a dish, plan the rest again.
- **Export.** The week as an image to share.
- **Account (optional).** The same planner on your phone and laptop, and a link that always shows your week to someone without the app.
- **Rules assistant (optional).** A chat that explains your plan and drafts rules. Off until you switch it on in Settings, and
  it needs your own Gemini key.

Everything is stored in your browser. The server draws the exported image and logs error reports, and for someone with an
account it keeps one copy of their planner; without one it stores nothing. The Privacy page (`/privacy`) says exactly what leaves the browser.

## Run it

Needs a current Node.js LTS release.

```bash
npm install
npm run dev      # http://localhost:3000
```

Accounts work at once: development runs its own Postgres inside the server (PGlite), stored in `.data/`. Delete that folder
to start over. Do not run two development servers on it at once.

For production: `npm run build`, then `npm start` with the settings below. The build downloads its fonts from Google Fonts, so it needs a network connection.

## Check it

```bash
npm test                  # all tests
npx vitest run src/path/file.test.ts
npx tsc --noEmit          # types
npm run lint
npm run rule-cases        # the planner's rule cases; writes rule-cases-report.html
```

## Environment variables

None are needed for development. In production the server says what is missing and stops unless these are set
(`.env.example` has the details):

| Variable | Value |
|---|---|
| `BETTER_AUTH_URL` | The https address people open, such as `https://planner.example.com`. |
| `BETTER_AUTH_SECRET` | At least 32 random characters: `openssl rand -base64 32`. Changing it signs everybody out. |
| `DATABASE_URL` | A Postgres address, pooled if the host is serverless. |

For tests only:

| Variable | Effect |
|---|---|
| `TEST_DATABASE_URL` | Runs the account tests on this Postgres instead of PGlite. It must be migrated, and **its accounts are deleted**. Add `--no-file-parallelism`. |
| `RULE_CASES_REPORT=1` | Writes the rule case report (set by `npm run rule-cases`). |
| `MEASURE_BUDGET=1` | Also runs the slow search budget measurement. |

The Gemini key is not one of them: each person enters their own in the app, and it stays in their browser.

## Put it online: Vercel and Neon

Any Node host and any Postgres will do; nothing here is specific to these two. Vercel's Hobby plan is for personal,
non-commercial use.

1. **Database.** In Neon, create a project in a region near your users, such as Singapore. From "Connect", copy two addresses of the
   same database: the pooled one (its host contains `-pooler`) and the direct one.
2. **Tables.** On your machine, in this folder: `DATABASE_URL="<direct address>" npm run db:migrate`.
3. **App.** In Vercel, import the repository. The framework is found by itself; keep the build settings. Do not deploy yet, or let
   the first deployment go without settings and redeploy after step 5.
4. **Region.** In the project's Settings, Functions, choose the region nearest to the database.
5. **Settings.** In Settings, Environment Variables, add for Production: `DATABASE_URL` (the pooled address), `BETTER_AUTH_SECRET`
   and `BETTER_AUTH_URL` (the project's address, or your own domain once it is connected). Mark the first two as sensitive.
6. **Deploy**, then sign up in the app, plan a week and open its share link in a private window.

Later: run step 2 again **before** deploying a version that adds a file to `drizzle/`. When the address people use changes, change
`BETTER_AUTH_URL` and redeploy, or signing in is refused. Preview deployments have none of these settings, so their server
routes do not work; give them a database of their own if you need them, never the production one.

Neon's free database sleeps after a few idle minutes, so the first request after a pause is slower. The app waits, tries again, and
keeps working on the browser's copy meanwhile.

## Before opening it to others

- Fill in the operator's name, contact and hosts in `src/app/privacy/operator.ts`. They show as highlighted placeholders until then.
- Run it over HTTPS behind one proxy that sets `x-forwarded-for`, as hosting platforms do. The rate limits read
  the caller's address from it. Those on signing in are counted in the database; the others count per server instance, so use your
  host's own limits as well.

## Where things are

`src/planner` plans, `src/rules` defines the rules, `src/db` stores, `src/server` keeps accounts, `src/app` and `src/components` show. Start with
[docs/architecture.md](docs/architecture.md); working conventions are in [CLAUDE.md](CLAUDE.md).
