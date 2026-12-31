# Food Planner

Plans a week of Indian meals for a household: breakfast, lunch and dinner for seven days, from your own dishes and your
own rules.

- **Library.** Dishes grouped into parts (Base, Curry, Subzi and Extras to start with), with categories and tags. A dish can say
  what it is served with or comes with.
- **Rules.** Plain statements such as "Rice-based: lunch only" or "at most one Curry per meal", from Always down to Sometimes.
- **Plan.** A week that follows the rules as well as it can and says where it could not. Lock what you like, swap a dish, plan the rest again.
- **Export.** The week as an image to share.
- **Rules assistant (optional).** A chat that explains your plan and drafts rules. Off until you switch it on in Settings, and
  it needs your own Gemini key.

Everything is stored in your browser. The server draws the exported image and logs error reports; it stores no
plans. The Privacy page (`/privacy`) says exactly what leaves the browser.

## Run it

Needs a current Node.js LTS release.

```bash
npm install
npm run dev      # http://localhost:3000
```

For production: `npm run build`, then `npm start`. The build downloads its fonts from Google Fonts, so it needs a network connection.

## Check it

```bash
npm test                  # all tests
npx vitest run src/path/file.test.ts
npx tsc --noEmit          # types
npm run lint
npm run rule-cases        # the planner's rule cases; writes rule-cases-report.html
```

## Environment variables

None are needed to run the app. For tests only:

| Variable | Effect |
|---|---|
| `RULE_CASES_REPORT=1` | Writes the rule case report (set by `npm run rule-cases`). |
| `MEASURE_BUDGET=1` | Also runs the slow search budget measurement. |

The Gemini key is not one of them: each person enters their own in the app, and it stays in their browser.

## Before opening it to others

- Fill in the operator's name, contact and host in `src/app/privacy/operator.ts`. They show as highlighted placeholders until then.
- Run it over HTTPS behind one proxy that sets `x-forwarded-for`, as hosting platforms do. The rate limits on the two API
  routes read the caller's address from it, and count per server instance; use your host's own limits as well.

## Where things are

`src/planner` plans, `src/rules` defines the rules, `src/db` stores, `src/app` and `src/components` show. Start with
[docs/architecture.md](docs/architecture.md); working conventions are in [CLAUDE.md](CLAUDE.md).
