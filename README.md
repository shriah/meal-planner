# Food Planner

Plans a week of home-cooked meals for a household: breakfast, lunch and dinner for seven days, from your own dishes and your
own rules.

- **Setup.** Say which cuisines you cook (Chinese, Indian, Italian, Mexican, Middle Eastern, simple home cooking, or only your own dishes)
  and what you eat, and you get dishes and a first week.
- **Library.** Dishes grouped into parts (Main and Side; Base, Curry, Subzi and Extras for Indian food), with categories and tags. A dish can say
  what it is served with or comes with.
- **Rules.** Plain statements such as "Soups only at lunch" or "at most one Side per meal", from Always down to Sometimes.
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

Accounts work at once: development runs its own Postgres inside the server (PGlite), stored in `.data/`, and writes emails to
`.data/outbox/` instead of sending them: open the newest `.txt` there for the link. Delete `.data/` to start over. Do not run two development servers on it at once.

For production: `npm run build`, then `npm start` with the settings below. The build downloads its fonts from Google Fonts, so it needs a network connection.

## Check it

```bash
npm test                  # all tests
npx vitest run src/path/file.test.ts
npm run typecheck         # types
npm run lint
npm run rule-cases        # the planner's rule cases; writes rule-cases-report.html
```

## Environment variables

None are needed for development. In production the server says what is missing and stops unless these are set, or
accounts are switched off (`.env.example` has the details):

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_ACCOUNTS` | Set to `off` to run the planner alone, without accounts, sync or share links. None of the others are then needed. Read at build time, so redeploy after changing it. |
| `BETTER_AUTH_URL` | The https address people open, such as `https://planner.example.com`. |
| `BETTER_AUTH_SECRET` | At least 32 random characters: `openssl rand -base64 32`. Changing it signs everybody out. |
| `DATABASE_URL` | A Postgres address, pooled if the host is serverless. |
| `RESEND_API_KEY` | Sends the emails about accounts. See "Email: Resend" below. |
| `EMAIL_FROM` | Who they come from: `Food Planner <hello@example.com>`, on your own domain. |

For tests only:

| Variable | Effect |
|---|---|
| `TEST_DATABASE_URL` | Runs the account tests on this Postgres instead of PGlite. It must be migrated, and **its accounts are deleted**. Add `--no-file-parallelism`. |
| `RULE_CASES_REPORT=1` | Writes the rule case report (set by `npm run rule-cases`). |
| `MEASURE_BUDGET=1` | Also runs the slow search budget measurement. |

The Gemini key is not one of them: each person enters their own in the app, and it stays in their browser.

## Put it online without accounts

The quickest start, and the only one that needs no domain: import the repository in Vercel, add `NEXT_PUBLIC_ACCOUNTS` = `off` for
Production and Preview, and deploy. People plan, make shopping lists, export and back up as usual, all in their own browser. To add accounts
later, remove the variable, follow the steps below and redeploy. Nobody loses a planner.

## Put it online: Vercel and Neon

Any Node host and any Postgres will do; nothing here is specific to these two. Vercel's Hobby plan is for personal,
non-commercial use.

1. **Database.** In Neon, create a project in a region near your users, such as Singapore. From "Connect", copy two addresses of the
   same database: the pooled one (its host contains `-pooler`) and the direct one.
2. **Tables.** On your machine, in this folder: `DATABASE_URL="<direct address>" npm run db:migrate`.
3. **App.** In Vercel, import the repository. The framework is found by itself; keep the build settings. Do not deploy yet, or let
   the first deployment go without settings and redeploy after step 6.
4. **Region.** In the project's Settings, Functions, choose the region of the database: Singapore (`sin1`) for a Neon project in
   `aws-ap-southeast-1`. It matters more than anything else for speed: signing in makes 7 queries one after another and setting a
   password 20, each about 1 ms in the database but 50 to 100 ms away from it.
5. **Email.** Do the steps under "Email: Resend" below. With accounts on, the server does not start without its two settings.
6. **Settings.** In Settings, Environment Variables, add for Production: `DATABASE_URL` (the pooled address), `BETTER_AUTH_SECRET`,
   `RESEND_API_KEY`, `EMAIL_FROM` and `BETTER_AUTH_URL` (the project's address, or your own domain once it is connected; the links in
   emails start with it). Mark the first three as sensitive.
7. **Deploy**, then sign up in the app with an address you can read, plan a week and open its share link in a private window. Also try
   "Forgot password?", and an address at another mail company.

Later: run step 2 again **before** deploying a version that adds a file to `drizzle/`. When the address people use changes, change
`BETTER_AUTH_URL` and redeploy, or signing in is refused. Preview deployments have none of these settings, so their server
routes do not work; give them a database of their own if you need them, never the production one.

Neon's free database sleeps after a few idle minutes, so the first request after a pause is slower. The app waits, tries again, and
keeps working on the browser's copy meanwhile.

### Working on a copy of the database

Development needs no Neon: without `DATABASE_URL` it runs its own Postgres. To try something on the real thing, use a branch other
than the production one. `neon link` ties this folder to the project, then `neon deploy --branch development` writes that branch's
`DATABASE_URL` to `.env.local`, which Git ignores. `neon.ts` holds the settings of new branches. Never pull the production branch:
the app on your machine would then change real accounts.

## Email: Resend

An account works once the link in an email is opened, so the app needs to send some. Resend's free plan allows 100 a day and 3,000 a
month (December 2026). You need a domain of your own: without one Resend delivers only to the address you signed up there with,
and an address such as `…vercel.app` cannot be used.

1. **Account.** Sign up at resend.com.
2. **Domain.** Under Domains, add yours, or better a part of it only for this, such as `mail.example.com`. Choose the region nearest to
   your users. Leave click and open tracking off: the links must arrive as they were written.
3. **DNS records.** Resend shows the records to add (for DKIM and SPF, types TXT and MX). Copy each one exactly to where your domain's DNS is
   managed, then press verify. It can take from minutes to a day.
4. **DMARC.** If your domain has no record named `_dmarc` yet, add one of type TXT: name `_dmarc.example.com`, value `v=DMARC1; p=none;`.
   Mail companies trust the emails more with it. When they have arrived well for some weeks, `p=quarantine` also stops others from
   using your name; make sure first that any other email from this domain is signed too.
5. **Key.** Under API Keys, create one with "Sending access", limited to this domain. It is shown once.
6. **Two variables** in Vercel, for Production: `RESEND_API_KEY` is the key, marked as sensitive; `EMAIL_FROM` is
   `Food Planner <hello@mail.example.com>`, with the domain you verified.

The app stops at 60 sign-up and 30 password emails a day, under the free plan's 100 (`src/server/email-limits.ts`; raise them with your
plan). When Resend refuses an email, the server log has "Sending an email failed" with its reason, such as `DAILY_QUOTA_EXCEEDED`.
Resend keeps each email for 30 days, where you can see whether it was delivered.

## Before opening it to others

- If you run your own copy, put your name, contact and hosts in `src/app/privacy/operator.ts`.
- Run it over HTTPS behind one proxy that sets `x-forwarded-for`, as hosting platforms do. The rate limits read
  the caller's address from it. Those on signing in are counted in the database; the others count per server instance, so use your
  host's own limits as well.

## Where things are

`src/planner` plans, `src/rules` defines the rules, `src/db` stores, `src/server` keeps accounts, `src/app` and `src/components` show. Start with
[docs/architecture.md](docs/architecture.md); working conventions are in [CLAUDE.md](CLAUDE.md).
