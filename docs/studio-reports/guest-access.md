# Guest access and the per-owner spend cap

> Dated report. Since 2026-12-07 the repository holds only studio (`docs/studio-reports/clean-project.md`): the September app is gone, migrations 001–029 are one `migrations/001_kely.sql`, the local database is `kely` (not `kely_revival` or `kely_fixture`), and the work is on `main`.

Built 2026-12-07 on `revival/studio`, uncommitted. Robert wants to hand the studio to acquaintances as a private beta by link, with no registration, spending his OpenAI balance under a ceiling.

## How to switch it on

| Variable | Effect |
|---|---|
| `KELY_STUDIO_GUEST=true` | The landing's site field creates a guest account bound to the browser cookie and starts the site reading. Works under `KELY_RUNTIME=cloud`. |
| `KELY_STUDIO_OWNER_CAP_USD=<number>` | Ceiling per owner (guest or not), checked inside the global cap. Unset: no ceiling, except in guest mode, where it defaults to 0.5. |
| `KELY_STUDIO_SPEND_CAP_USD` | Unchanged: the hard ceiling for everyone together (default 7). |

Locally: `node scripts/studio-dev.mjs --guest` (canned), `--guest --live` for live text. Migration `027_studio_guest.sql` must be applied first (done on `kely_revival`; the cloud database needs Robert's "да"; `render.yaml` runs `migrate.ts` before deploy and the app refuses to start without it). With `KELY_STUDIO_GUEST` unset nothing changes: email sign-up stays closed in the cloud and opens locally through `KELY_STUDIO_SIGNUP`.

The 0.5 default: a brand reading is about $0.02 and a set of three versions about $0.05, so 0.5 is several posts with headroom for worst-case reservations. Robert's own account is an owner too, so in guest mode he gets the same ceiling unless he sets a higher one.

## What changed

- **Auth** (`src/server/auth.ts`): Better Auth's `anonymous` plugin (installed version 1.7.3), with deletion of anonymous users turned off and a placeholder email on `guest.kely.invalid`. Better Auth's built-in limiter is off for `/sign-in/anonymous`: it reads no client address from a multi-entry `X-Forwarded-For` and would pool every visitor behind a proxy into one 3-per-10-seconds bucket. Migration 027 adds `user.is_anonymous` and the `studio_guest_grant` table; `src/server/db/schema.ts` gets the column.
- **Auth route** (`src/app/api/auth/[...all]/route.ts`): `POST /api/auth/sign-in/anonymous` is handled first. Flag off → `403 GUEST_CLOSED`. A request that already has any session → `{ existing: true }`, nothing created (a signed-in account or an earlier guest is never replaced). Otherwise the limit in `src/server/studio/guest.ts` (5 per client and 60 in total per rolling hour, under an advisory lock), then the plugin with an empty body (the visitor's body is never read). The client is the last `X-Forwarded-For` entry, an IPv6 address counted by its /64 and an IPv4-mapped address as plain IPv4. Host and origin checks as before; the cloud allowlist of other auth paths is unchanged. Error answers now also carry `code`.
- **Landing** (`src/components/landing/site-form.tsx`): submit calls the guest endpoint, then the existing `startFromSite` (create the one brand, start the reading, open the brand page). On `GUEST_CLOSED` it goes to sign-up as before. Outside my file list, but it is the one place the landing submit lives.
- **Pages**: `requireStudioUser` sends signed-out visitors to `/` in guest mode (sign-in otherwise); `/studio/sign-up` redirects to `/` in guest mode; on sign-in "New here?" points to the landing in guest mode. `studioUser()` returns `guest`.
- **Shell** (`src/components/studio/shell.tsx`): a guest sees "Your work stays in this browser for 7 days after your last visit." instead of the avatar menu (no email, no sign-out that would lose the work).
- **Spend** (`src/server/studio/spend.ts`): `reserveSpend` takes `ownerCapUsd` (default from the env) and, in the same advisory-locked transaction, sums the owner's settled cost plus pending worst case; above it, `owner_spend_cap_reached`. `ownerSpend().capReached` also turns true at the owner cap. `isBudgetStop` names the three budget codes.
- **Messages**: the global cap no longer prints "$7.00 spending cap"; it says "Kely's beta budget is used up for now, so this step was not started. Nothing was charged, and your work so far is kept." The owner cap says "You've used your share of Kely's beta budget…". An OpenAI 429 `insufficient_quota`/billing used to show "The model provider returned HTTP 429. Nothing was retried."; it is now `provider_quota` with the same plain wording (`src/server/studio/openai.ts`). `post/pipeline.ts` and `visual/handlers.ts` use `isBudgetStop`, so a variant or illustration stopped by any of the three is handled like the old global-cap case (one-line changes outside my file list).
- **September API** (`src/server/api.ts`, one line, forced by the shared auth): `viewer()` refuses anonymous sessions, so a guest cannot write September rows (`brand_workspace`, `brand_event`, `credit_account`).
- `scripts/studio-dev.mjs`: `--guest`.
- Docs: `docs/studio-architecture.md` (Spend guard, Data table, the unscoped-statement note, new Access section under Pages).

## What a guest can and cannot do

Can: everything a signed-up owner can in the studio API — one brand through the interface (the API allows more), any number of posts, uploads within the existing per-account limits (200 MB of uploads, 6 references, 24 images per post), live model calls through the spend guard up to the owner cap. Each guest sees only its own rows (every query is scoped by `owner_id`; verified: a second guest gets 404 on the first guest's brand).

Cannot: sign out or see an email; come back from another browser, after clearing cookies or after 7 days away (the work stays in the database but is unreachable); turn the guest into an email account (not built); use the September `/api/kely`. A visitor without a session cannot create a guest by GET, from another origin, or more than 5 times an hour from one address.

## Verification

- `verify.sh --integration` (after the review fixes): tsc clean; unit 250/250 (new `tests/studio-guest.test.ts`: the client key); studio integration 23/23, including the new `tests/integration/studio-guest.test.ts` (route closed without the flag, cookie-bound anonymous account with it, no second account over a session, a second client gets its own; hourly limits; one owner refused at the owner cap while another owner still spends).
- Headless Playwright, canned, guest mode on, two fresh profiles (not the shared pane):
  - Profile 1: landing → `basecamp.com` → brand check → idea → three questions → three versions → "Use the story" → edit → export, no account screen at any point. A reload of `/studio` showed the post. The PNG download returned `200 image/png`, 104 kB (it first returned 500 because the `deploy-shell` session's migration 028 was not yet applied to `kely_revival`; that session applied it).
  - Profile 2: own brand (`37signals.com`), different brand id; profile 1 reading profile 2's brand → 404. Header: wordmark and the guest line, no avatar.
  - Without a session: `/studio`, `/studio/sign-up?site=…`, `/studio/brand/new` → `/`. `GET /api/auth/sign-in/anonymous` → 404, `POST` with a foreign `Origin` → 403, no cookie set.
  - Budget message: profile 1's post set by hand to `failed` with the owner-cap error; the questions screen reads "Writing stopped. You've used your share of Kely's beta budget, so this step was not started. Nothing was charged, and your work so far is kept. Your answers are saved. Check them and write the three versions again." The last sentence comes from the existing screen and invites a retry that will be refused again; left as is.
  - After the review fixes the guest part was run again (profile 2, redirects, origin check, header): same results.
- Flag off (server restarted without `--guest`): landing submit → `/studio/sign-up?site=basecamp.com`, email sign-up → brand page with the avatar menu; guest endpoint → `403 GUEST_CLOSED`.
- `studio-reviewer` reviewed the diff; its findings and what was done are below.

Not verified: a cloud container or `KELY_RUNTIME=cloud` end to end (the route handles the guest path before the cloud allowlist); Render's real `X-Forwarded-For` shape; the September suites (`--integration-all` not run). No live calls; spend unchanged. Locally there is no `X-Forwarded-For`, so all local guests share one client key: the 6th guest within an hour is refused, expect it when testing.

## Review findings

Fixed: no owner cap in guest mode (now defaults to 0.5); Better Auth's limiter pooling all guests (off for this path); IPv6 rotation (/64); guest body not bounded (never read); September API accepting guests (refused); the "kept in this browser" line not saying for how long; contract drift in `docs/studio-architecture.md`.

Open, for Robert or the orchestrator:

- **Storage, high.** No total ceiling. Each guest may store 200 MB of uploads, and slide renders and site images are not counted. 60 guests an hour could fill the container disk, or with `KELY_STUDIO_ASSET_STORE=db` the Neon 1 GB shared with September data, long before money runs out. Fix belongs in `media/images.ts` / `store.ts` (not mine, `store.ts` is being changed by `deploy-shell`): a total studio byte ceiling or a small per-guest cap covering every asset kind. Should be done before the link goes out if assets go to the database.
- **Client address behind Render, medium.** If Render or a CDN appends an internal hop, every visitor shares one per-client bucket (5 guests an hour for everyone behind that edge); if it passes a client-supplied header through, the per-client limit does nothing and only the 60/hour total holds. Check once on the deployed service with a fake `X-Forwarded-For` and pick the entry by trusted hop count.
- **Money.** 60 new guests an hour × the owner cap reaches the global cap quickly; the global cap is what really bounds a determined visitor. Keep it at the balance you are willing to lose.
- **Site reading by anyone.** One analysis runs per process and brands per owner are unlimited in the API, so a few guests can keep real visitors at `site_busy` for minutes at a time. Readings use the existing sandboxed Chromium and address guards.
- **September databases.** The drizzle adapter now selects `is_anonymous`, so sign-in on a database without migration 027 fails with "column does not exist". `kely_fixture` has no migration tracker and does not have the column: the September app against `kely_fixture` cannot sign anyone in until the column is added by hand. Worth a line in CLAUDE.md's "Local state" (not in my file list).
- A guest who signs in by email in the same browser keeps the guest's work under the guest row, unreachable from the email account (no account linking).
- Rows in `studio_guest_grant` are never cleaned up (one small row per guest).

## Files for the commit

```
migrations/027_studio_guest.sql
src/server/auth.ts
src/server/api.ts
src/server/db/schema.ts
src/server/studio/env.ts
src/server/studio/guest.ts
src/server/studio/spend.ts
src/server/studio/openai.ts
src/server/studio/post/pipeline.ts
src/server/studio/visual/handlers.ts
src/app/api/auth/[...all]/route.ts
src/app/studio/session.ts
src/app/studio/sign-in/page.tsx
src/app/studio/sign-up/page.tsx
src/components/landing/site-form.tsx
src/components/studio/client.ts
src/components/studio/onboarding/account.tsx
src/components/studio/shell.tsx
scripts/studio-dev.mjs
tests/studio-guest.test.ts
tests/integration/studio-guest.test.ts
docs/studio-architecture.md   (my hunks: Data row, unscoped-statement note, Spend guard, Access section; the rest of its diff is deploy-shell's)
docs/studio-reports/guest-access.md
```
