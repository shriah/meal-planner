# MVP track D: launch basics

Goal: the app is safe and presentable to people other than its author. No Dexie upgrade.

## Behaviour and design

**Image export.** `src/services/export-schema.ts` holds the request schema and its limits (21 meals, 1000 characters a
meal, 100 for the week label, 100 KB a request). The client shortens a longer meal with "…", so a real week always
exports. `src/server/request-guard.ts` has what both POST routes share: JSON only, the body read up to a limit, the
schema, and a rate limit (`rate-limiter-flexible`, in memory). Bad input gets a 4xx and a plain message, which the board
shows. The image height comes from the content (Satori measures it) instead of an estimate.

**What the rate limit does.** It counts per server process and forgets on restart. Several instances each allow the full
amount. The client is the last address in `x-forwarded-for`, the one the nearest proxy wrote; with no proxy a caller can
invent it, and with two proxies everybody shares one. A cap per instance is the backstop. It stops accidents and simple
abuse, not a distributed one; that is the host's job.

**Errors.** `error`, `global-error` and `not-found` offer to try again, reload or go to the plan, and say nothing is
deleted. `DatabaseGate` replaces `SeedBootstrap`: it opens the database, then says what is wrong when it cannot (storage
unavailable, storage full, waiting for another tab, a newer version of the app). Pages that need no database (`/privacy`)
show without it.

**Error reports.** `POST /api/client-errors` writes one line to the server log. A report is the kind of error, where it was
caught, and positions in our own script files. It never has the message, the page address or anything typed, because a
message can quote a dish name. At most five a page load.

**Assistant.** `src/assistant/setting.ts`: on, off or not chosen, in `localStorage`; not chosen means on only when a key is
stored. `AssistantSettings` is the section for `/settings`; this branch has only a minimal page around it.

**Privacy.** `/privacy`, a list of sections, each about what exists today. Track E adds one for accounts and shared links.
The operator's name, contact and host are marked placeholders in `src/app/privacy/operator.ts`.

**Presentation.** Titles, icon, manifest, README. Security headers in `next.config.ts`. The content policy allows inline
scripts: a nonce would make every page render per request, and the pages are static. It still limits where scripts load
from and where data can be sent (this site and Gemini).

## Tests

Route handlers called with real requests and real rendering; the gate with real Dexie errors; the setting; the report
builder. In the browser, against the production build: planner worker, export, a Gemini call and the headers.

## Left out

Shared rate limits (needs a store), nonces, offline use (service worker), dish names in other scripts in the image (the
bundled font is Latin only, as before), CSP violation reports.
