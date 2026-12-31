# Security audit: accounts, sync and share links

31 December 2026, on branch `mvp/audit`. Done in two passes by an agent that did not write the code: the first from commit `08d990c`, the
second from `1e8fc9c`, after sign-up by email, password reset and the switch that turns accounts off were built.

**An audit lowers risk. It cannot show that there are no vulnerabilities**, and this one says nothing about what it lists as
not tested. Findings 4, 10, 11 and 14 were closed by the agent that built the email work; the second pass attacked that code and confirms them,
with what it found itself listed as 15 to 21.

## How it was done

The code and the installed libraries (Better Auth 1.7.32, Next.js 16.5.3, pg 8.23.1) were read. Then the production build ran on
localhost against a throwaway Postgres 16, and was attacked with several hundred real requests from made-up accounts and, for
the flows on a shared browser and the emailed link, a real Chrome. In the second pass Resend was replaced by a file on the same machine; no email left it. Every fix has a test that failed without it. The server tests also pass on that Postgres.

## Findings

Severity is for this app: a planner of meals, no payments, few users.

| # | Finding | Severity | State |
|---|---|---|---|
| 1 | Guesses at one account were limited per network address only | Medium | Fixed in `8973925` |
| 2 | Passwords were hashed at about a quarter of the cost OWASP asks for | Medium | Fixed in `8f1b1ad` |
| 3 | The planner of a deleted account was uploaded to the next account in that browser, without asking | Medium | Fixed in `e8e23ea` |
| 4 | Email is not verified: anyone can register someone else's address | Medium | Closed by the email work, confirmed |
| 5 | Run without a proxy that sets `x-forwarded-for`, a caller can invent addresses | Medium off Vercel, none on it | For the owner |
| 6 | "Sign out and delete it here" left the Gemini key in the browser | Low | Fixed in `76079d0` |
| 7 | A planner could be read from another account if the session changed between two requests | Low | Fixed in `37b1657` |
| 8 | A caller could write lines of its own into the server log, with an email in them | Low | Fixed in `551763a` |
| 9 | Oddly encoded paths got rate-limit counts of their own | Low | Fixed in `8973925` |
| 10 | Sign-up tells whether an email has an account | Low | Closed by the email work, confirmed; see 20 |
| 11 | Common passwords of ten characters are accepted | Low | Closed by the email work, confirmed |
| 12 | One client can use up the free plans' quotas | Low | For the owner |
| 13 | A database address without `sslmode` connects unencrypted | Low | Documented in `.env.example`, for the owner |
| 14 | No password reset | Not a hole, but data is lost | Closed by the email work, confirmed after fixing 15 and 16 |
| 15 | A sign-in or password change with the old password, sent while a reset or change ran, outlived it | Medium | Fixed in `2fdfb60` |
| 16 | A link sent before a password change still set a new password after it | Low | Fixed in `768391b` |
| 17 | Dots in an address gave one Gmail mailbox a fresh email limit each | Low | Fixed in `a88b25e` |
| 18 | A stranger can use up the email limits: for one address, or the day's total for everybody | Medium | For the owner |
| 19 | A link a stranger made for their own account signs you in to it, if you choose a password there | Low | Accepted |
| 20 | Sign-up's time can differ slightly between a new and a known address | Low | Accepted |
| 21 | A production build started with `NODE_ENV=development` used the development secret | Low | Fixed in `ce84734` |

**1. Guessing at one account.** 150 guesses at one account from 150 addresses at once were all let through to the password check.
Sign-ins are now also counted per account, 100 an hour, in one atomic statement; the same test lets 100 through. A limit like this
can be used to lock the owner out, so browsers that signed in before carry a signed cookie and are counted apart: under attack the
owner's browser got in, a forged cookie did not. *What remains:* during an attack the owner cannot sign in on a **new** device until up to an
hour after the attack stops. Devices already signed in are not affected.

**2. Hashing.** Better Auth uses scrypt with N=2^14, r=16, p=1. The [OWASP cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
lists N=2^16, r=8, p=2 among its equal settings, which is now used: 64 MB for about 190 ms on the audit's laptop, against 32 MB and 46 ms. Node runs at most four
at once, so 256 MB at worst. It has not been timed on a small Vercel function. The cost is stored with each hash, so it can be raised later.

**3. Next account on a shared browser.** Deleting an account keeps the planner in the browser. The app also forgot whose it was, so the
next person to sign up there got it saved into their account. They are now asked, as after a sign-out. This also asks somebody who makes a new
account after deleting their own.

**4. Someone else's address.** A stranger can sign up with your address. You then cannot, and there is no way to claim it back except through the
database. The stranger learns nothing about you, and anything in that account is theirs. The danger comes if you are ever
let into an account a stranger made. *Recheck:* verifying or resetting must end all earlier sessions and replace the earlier password; an
unverified account must not block the address; planner and share link must not carry over from before verification.
*Closed:* sign-up no longer takes a password. The link in the email sets it, so only the mailbox's reader ever has one. Before that nobody can sign in, so there is no session, planner or link to carry over. Tests: "somebody signs up with an address that is not theirs" in `src/server/account-links.test.ts`.

**5. Client address.** The last address in `x-forwarded-for` is used. Vercel [documents](https://vercel.com/docs/headers/request-headers) that it overwrites the header. With `next start` open to
the world, a caller can send any value and the per-address limits fall away; only the per-account limit remains. A proxy that writes an
address with a port, or none, puts everybody in one shared count of 10 sign-ins per 5 minutes. Check this before moving to another host.

**7. Session changes between requests.** Needs another tab to sign in to a second account in the moment between two requests. Found by reading; the test forces it.

**8, 9. Log and paths.** Better Auth logs a rejected return address as it was sent, line breaks included; only the fixed part of a message is logged now. It
also counts tries by the letters of the path, so `s%69gn-in` had its own count. That did not reach the password check, but each spelling added a row. The route now passes on the name it checked.

**10. Enumeration.** Sign-up answers 422 for a taken email, and sooner (1 ms against 52 ms). Without email this cannot be hidden, as the person has to be
told something. It is limited to 10 an hour per address. Sign-in does not tell: same message, status and time (198 and 196 ms).
*Recheck:* with verification required Better Auth can answer the same either way; check message, status and time of sign-up, resend and reset.
*Closed:* status, body and headers are the same for a new, a waiting and a confirmed address, also for two at once and at every limit. Answers leave on the next half second, and a reset's email after the answer. Small differences could
still show for work that ends right at a half second; the limits leave few tries to measure it. Resending is signing up again. Tests: "answers the same …" and "limits" in the same file.

**11. Passwords.** The least is 10 characters, and `1234567890` is accepted. Refusing a list of common passwords, or 15 characters, would help more than any limit above.
*Closed:* zxcvbn's lists and patterns, with the person's email added, refuse what takes under a million guesses, wherever a password is set. Tests: "a password that is easy to guess", and `src/server/weak-password.test.ts`.

**12. Quotas.** A signed-in client may read a 4 MB copy 30 times a minute, about 7 GB an hour, and sign-ups allow 10 accounts of 4 MB an hour per address. Limits held in
memory are per server instance. Nothing leaks, but the app could stop until the quota renews. Set usage alerts with both hosts, and use Vercel's firewall if it happens.

**13. Database connection.** Use `sslmode=verify-full`. The installed `pg` treats `require` the same, but says its next major version will not.

**14. No reset.** A forgotten password means the account is lost; the sign-up form says so. *Recheck:* reset tokens are random, single use, short-lived and not logged, do
not leak through the referrer, and a reset ends every session. Reset and resend need limits per account as well as per address.
*Closed:* tokens have 24 random characters, are stored hashed, work once for an hour, and sit after the `#` of the link, which browsers send to no server. A reset ends every session and all other links. Limits are per mailbox, per caller and per day. Tests: "a forgotten password", "a link" and "limits" in the same file.

**15. Old password in the same moment.** Checking a password takes about 190 ms. Whoever knew the old one could send a sign-in just before the owner's reset, and
get a session just after it had ended them all: 36 of 72 such sign-ins survived a reset and 12 of 72 a change. A password change sent the same way
could replace the owner's new password. A session now counts only if the password it rests on is still the account's; the same test leaves 0 of 72 in both cases. *What remains:*
a change that passes its last check in the few milliseconds in which a reset is stored could still win. Resetting again ends it. Tests: `src/server/password-races.test.ts`.

**16. Links after a change.** Somebody who can read the mailbox could undo a password change for up to an hour with a link sent before. A change now ends the links, as a reset did.

**17. Dots.** Gmail ignores dots, so seven spellings of one address got seven emails where three are allowed. The limit now ignores dots everywhere. Other mail services have rules of their own that are not known here.

**18. Limits used against people (for the owner).** Confirmed: three sign-ups by a stranger with your address make your own request for a reset answer "too many" for up to an hour. By the numbers set, six over two hours do so for a day. The emails the stranger caused do hold
links that work, for an hour. And three network addresses asking for 30 resets, for made-up emails too, stop password resets for everybody until the day's count ends; for sign-ups six addresses would do. Nothing leaks and nobody who is signed in
notices. Any fixed limit can be used this way. What helps: a paid email plan with higher totals (`IN_TOTAL` in `src/server/email-limits.ts`), a challenge such as Turnstile before the two forms, or the host's firewall.

**19. Somebody else's link.** The page says whose account the link is for. Whoever still chooses a password there is signed in to the stranger's account, and by reading, a planner that was never in an account is saved to it. A planner that belongs to another account is not
saved without asking. The same holds for any site where a person signs in with details they were given.

**20. Time of sign-up.** Answers leave on the half second. Known and unknown addresses were compared 8 to 60 times each, by turns, for sign-in, sign-up and reset, with a fast, slow and failing mail service, and at each limit. Status, body and header names were
the same in all, and medians within 1 ms. Only when the work ends right at a half second (here, with a mail service that takes 300 ms) do answers fall on both sides, 33 of 40 for known addresses and 36 of 40 for new ones, which is within chance. A
new address does two more writes, so a slower database would widen this. Three tries an hour, each sending an email to the person, are too few to use it.

**21. Development secret.** A production build started with `NODE_ENV=development` and no settings ran, and signed cookies with the secret that is written in this repository. It had no database unless that was set, so it needs two mistakes at once. The build now decides, not the variable at the start.

### Accepted

- Sign-in while already signed in leaves the earlier session valid until it expires. Changing the password ends it.
- Sessions last 60 days from last use with no upper bound, and there is no list of them. Changing the password ends the others.
- Session tokens are plain text in the database, but useless without the signature made with `BETTER_AUTH_SECRET`; a bare token was refused.
  Share tokens are plain too, and planners are readable to whoever reads the database.
- The content policy allows inline scripts, since the pages are static. It would not stop an injected script; React's escaping does that.
- Guesses through "change password" or "delete account" need a stolen session and are limited per address, not per account.
- Revision numbers too big for the database, a zero byte in a share token, the `TRACE` method and a broken `%` in a path answer 500. Nothing is changed or told.
- A share link's address is in the host's request log, as with any page.
- Cookies are named with `__Secure-`, not `__Host-`: on a domain of your own, another site under the same domain could plant one, which signs people out or in to its account.

## What was checked, by area

1. **Sign-up and sign-in.** Capital letters, spaces, `+`, duplicates and eight sign-ups at once: one account each. 129 and 9,000 character passwords are refused before hashing. Extra
   fields (`emailVerified`, `id`, `role`, `createdAt`) were ignored.
2. **Guessing.** 60 at once from one address: 10 let through, so the counter does not race (the race in GHSA-44jh-23m7-hpcf is fixed from 1.7.7). IPv6 is counted per /64. Our internal address header cannot be set by a caller.
3. **Sessions.** 32-character random token, HMAC-signed cookie, `HttpOnly`, `SameSite=Lax`, and `Secure` with the `__Secure-` name when the address is https. New token at each sign-in. Tampered, bare and wrongly signed tokens
   were refused. Copies of the cookie stopped working after sign-out, password change and account deletion. There is no session cache. The server exits if any of its settings is missing, and refuses a short secret; it cannot tell a long weak one.
4. **Request forgery.** Another origin, `null`, none, look-alikes, and `Host` or `x-forwarded-host` changed to match: 403. No CORS headers. The fallback to the request's own host is for development only.
5. **Authorization.** Reading, writing and deleting another account's copy and link failed. Old, future and simultaneous revisions gave 409. Of Better Auth, only the five endpoints then in `OPEN` answered; about 30 others were tried by GET and POST, with encoded, doubled and dotted paths.
6. **Share links.** 256 random bits. The page holds no email, id, notes, part names or unplanned dishes. Replaced, switched-off and deleted links give 404. It is `no-store`, `noindex` and `no-referrer`, and sets no cookie.
7. **Injection.** All queries are parameterised. A dish named as HTML with a script showed as text on the shared page and in the library. Return addresses to other sites were refused (`//`, `/\`, `javascript:`). `__proto__` keys in a planner were dropped. No `dangerouslySetInnerHTML`.
8. **Bodies.** 5 MB, false lengths, broken JSON and 1.5 million nested brackets: refused or stored within half a second, with no crash. Failures logged the kind of error and place, no values.
9. **Browser.** After "sign out and delete": no planner, key or account in storage; the unreadable known-browser cookie stays. "Keep it here" keeps the planner by choice, and the next account is asked. A save names its account and is refused for another. There is no service worker.
10. **Dependencies.** `npm audit` for production lists one moderate advisory (esbuild's development server, through `drizzle-kit`), which the app does not run. Installed versions are past the latest security releases found for Better Auth (1.7.16) and Next.js (16.5.2). No secrets were found in this branch's history by pattern search.
11. **Taking over an address.** A stranger's sign-up before, during and after the owner's gives the stranger no session, password or cookie, whatever extra fields are sent. The link of one account did nothing to another, also when another email was sent with it.
12. **Links.** 24 random letters and digits (142 bits), stored as SHA-256. Ten uses at once: one worked. Two links of one account at the same moment both work and the later password stays; everything sent before is then over. Used, expired and older links, and those of a deleted account, were
    refused, also after signing up again. The token was in no log, request, referrer or browser storage, and not in the address or history entry after use. Until then it is in that tab's address. Error reports have no address in them, by reading. Better Auth's own link addresses are not reachable.
13. **Emails.** The answers of 26 odd addresses were looked at: several in one field, line breaks, encoded line breaks, angle brackets, quotes, look-alike letters, too long, and not text. All that could reach a second person were refused, and each email had one recipient. Nothing a caller sends besides the address is in
    the email, and the address only inside the encoded link. A forged `Host`, `x-forwarded-host` or `forwarded` did not change the link.
14. **Email limits.** 20 at once for one mailbox sent 3; 12 at once with two left in the day sent 2; 15 at once from one caller sent 10.
15. **Clean-up.** It deleted a sign-up 30 days old and unconfirmed, and kept a confirmed account, one with a planner and one just asked for again. Ten confirmations at the same moment as four clean-ups lost none; by reading, one could be lost within about a millisecond, before anything is stored in it.
16. **Known browser.** Its cookie came only with a session or a right link, not from asking or a wrong token.
17. **Weak-password check.** At most 5 ms for 128 characters, over 17 patterns made to be slow and 300 random ones; longer ones are not looked at. Only a valid link or session learns its answer.
18. **/set-password.** `frame-ancestors 'none'`, `no-referrer`, `noindex`, the app's content policy, and no scripts from elsewhere. Opening the link changes nothing until the button is pressed.
19. **Accounts switched off.** A production server without settings stopped, naming them, when the switch was missing, empty, misspelt, or set to `Off`, `off␠`, `false`, `0` or `on`. With `off` every account route answered 404 and shared plans were not found, whether it was set at the build or
    only at the start; a build with `off` cannot be switched on at the start. No database or outbox was made, and the development secret, database and outbox stay out of production's reach. `/set-password` shows "Page not found", though with status 200, as the page is made at the build.

## Not tested

- Anything on real Vercel or Neon: forwarded headers, the pooler, function memory and time, cold starts, https itself.
- Image export and the rules assistant, beyond their shared request checks. The development server. Browsers other than Chrome.
- Large or distributed load. Resend itself, and how mail programs and link scanners treat the emails.
- How a slower database and mail service, as in production, change the times in 20.
