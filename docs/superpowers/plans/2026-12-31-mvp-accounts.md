# MVP track E: accounts, sync and a share link

A person signs in on their phone and laptop and has the same planner on both, and can send a link that always shows the
current week. Without an account the app works as before and makes no request about accounts.

## Behaviour

- **Account** (own section on `/settings`): sign up, sign in, change password (signs out other devices), sign out, delete the
  account (asks for the password). Sign-up says there is no password reset yet and points to the backup file.
- **Sync.** The browser copy is the working copy. Changes are uploaded a few seconds after they settle. A newer copy on the
  server is loaded when nothing changed here. If the person is already using the page, it waits behind a "Load it" button,
  because loading reloads the app.
- **Both changed:** nothing is written. A panel shows both copies with dates and counts, offers each as a backup file, and the
  person picks one. First sign-in on a browser with its own data is the same choice. An untouched starting library is
  replaced without asking, and is not uploaded either, so it can never stand in the way of real data.
- **State shown:** saved, saving, cannot reach the account and will retry, newer copy ready, needs a choice, sign in again.
- **Sign out** keeps the planner in this browser by default, no longer synced; or clears it from this browser. If another
  account signs in on kept data and has nothing stored, the person is asked before it goes into that account.
- **Share link:** one per account, made on the plan board. Shows this week, with next week one tap away. It can be replaced or
  switched off, and dies with the account.

## Design

- **Server** (`src/server`): Better Auth over Drizzle and Postgres. Only the endpoints we use are reachable. Two tables of our
  own, both keyed by account and removed with it: `planner_snapshot` and `share_link`.
- **Revision.** A save names the revision it was based on and is one conditional write, so two saves cannot both win. It also
  names the account it is for, and an id: if the reply is lost, the browser recognises its own save instead of asking.
- **What changed here** is a fingerprint of the snapshot's tables compared with the one of the last sync, not a flag a missed
  write could leave wrong. Copies with equal content are never a conflict.
- **Sync state** is in `localStorage`: account, revision, fingerprint. The session is an HTTP-only cookie.
- **Loading a copy** goes through `restoreSnapshot`, which now can refuse if the stored data is not what was compared.
- **"This week"** on a shared page is worked out in the time zone the link was made in, not the server's.
- **Shared view** is built on the server from the stored snapshot and holds only day, meal and dish names.
- **Production** refuses to start without its secrets. The build does not need them. Migrations are Drizzle's:
  `npm run db:generate` after a schema change, `npm run db:migrate` to apply. Development applies them on start.
- **Postgres**, because free hosts with it are many and a database moves between them. The driver is `pg` over the host's pooled
  address: plain Postgres, so no host's own client. Every write is one statement, which any pooler allows, so no transactions are
  needed. Development and tests run PGlite in the process, with the same schema and migrations; production builds leave it out.
- **Made for a small free database.** It is asked when the page opens, on return, when the network comes back, and after changes
  settle, never by the clock. The revision is compared before a planner is sent. No answer is retried three times, then waits.

## Tests

Route handlers against PGlite, and against a real Postgres with `TEST_DATABASE_URL`: two accounts, stale and concurrent saves, wrong origin, size and shape, rate limits,
a deleted account. The sync client against those same handlers with two browsers. Then two real browser sessions.

## Left out

Password reset and email verification (no provider), merging two copies, history of saved copies, several links per account,
past weeks on a shared page.
