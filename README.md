# Vouch

Vouch connects job candidates with people who can refer them. Candidates and referrers each swipe through profiles of the other role. When two people like each other, a match is created and chat opens.

This repository does not include evidence for a public user count. Earlier copy that said “200+ users during early testing” has been removed.

## Build status

Baseline right after importing `cursor/finish-vouch-flow-dead` (Node 24, `npm ci`):

| Check | Baseline | Now |
| --- | --- | --- |
| `npm run lint` | pass (0 errors, 3 warnings: unused consts in `src/lib/theme.ts`, anonymous default export in `postcss.config.mjs`) | pass |
| `npm run typecheck` | pass | pass |
| `npm test` | pass (6 tests) | pass |
| `npm run build` with `NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=dummy` | **fail**: prerendering `/admin/seed` and `/onboarding` threw `SupabaseConfigError` | pass |

Fix: `createServerSupabase()` read the Supabase config before calling `cookies()`. During `next build`, Next only learns that a page is dynamic when it calls `cookies()`, so the config check threw first and the build tried to prerender a signed-in page. Calling `cookies()` first makes those pages dynamic. Without that order, any build without a real anon key (CI, a fresh clone) fails.

## Database tests (`npm run test:db`)

```bash
npm run test:db
```

`scripts/test-db.sh` builds a throwaway Postgres 17 cluster in a `mktemp` dir (unix socket only, superuser named `postgres` like on Supabase) and loads `tests/db/00_supabase_shim.sql`. It then applies every `supabase/migrations/*.sql` in filename order and runs `tests/db/[1-9]*.sql`, all with `ON_ERROR_STOP=1`. An `EXIT` trap stops the server and deletes the dir. It never connects to a Supabase project.

The shim stands in for what Supabase provides: the `anon`/`authenticated`/`service_role` roles (`service_role` has `BYPASSRLS`), `auth.users`, `auth.uid()`/`auth.role()`/`auth.jwt()` reading `request.jwt.claims`, minimal `storage.buckets`/`storage.objects`/`storage.foldername()`, and the `supabase_realtime` publication. It also copies Supabase's default privileges, so every new table and function in `public` is granted to the three API roles. Without that, a privacy test would pass for the wrong reason (nobody has any grant at all).

Tests act as a user inside a transaction:

```sql
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"<uuid>","role":"authenticated"}';
-- DO blocks RAISE EXCEPTION on failure; expected denials are caught with
-- EXCEPTION WHEN insufficient_privilege.
rollback;
```

**Server binaries.** The script uses `$PG_BIN` if set, then `/usr/lib/postgresql/17/bin`, then `.tools/pg17/...`. This machine only had the Postgres client package and no root, so the server was unpacked locally (apt checks the package signature; nothing is installed system-wide):

```bash
mkdir -p .tools/dl && (cd .tools/dl && apt-get download postgresql-17)
dpkg-deb -x .tools/dl/postgresql-17_*.deb .tools/pg17
```

**Fixes to existing migrations** (old file names; phase 1 renamed them, e.g. `0001_init.sql` is now `20250101000200_init.sql`). A fresh database could not apply them in order. Two small changes, neither of which changes anything for a database that already ran them:

- `0001_init.sql` ran `create extension vector` unconditionally. Nothing uses pgvector, and plain Postgres doesn't ship it, so it now runs only when the extension is available.
- `0001_init.sql` created the policy "Referrers can view matched candidate profiles" (which reads `matches`) above the `create table matches`. It was moved below. `0005` drops and recreates the same policy anyway.

The duplicate `profiles` creation in `0000_create_profiles.sql` and `0001_init.sql` was not a problem: both use `create table if not exists`, so `0000`'s version (nullable `role`, plus `full_name`, `phone`, `portfolio`, `previous_state`, `updated_at`) is the one that exists.

## Swipes, matches and privacy (migration 0006)

**Data.** `swipes(swiper_id, target_id, liked, created_at)` has one row per decision, keyed on the pair. A re-swipe overwrites the row. A match is a `matches` row that `record_swipe` writes with `status = 'accepted'`, which is what unlocks chat. The server's `score`/`breakdown` are stored on the match. `job_id` stays null because matching is person to person. `ai_explanation` caches the AI text for the match. (The old per-side `candidate_response`/`referrer_response` columns and their trigger were dropped in phase 1, see below.)

**Why `record_swipe` is one `SECURITY DEFINER` function.** "Save my swipe, check whether they liked me, create the match" has to be atomic. If the app ran those as three API calls, a crash between them could leave a mutual like with no match. The function runs them in one transaction. `SECURITY DEFINER` lets it write `swipes` and `matches`, which users have no write grants on, because the function runs as the table owner.

One transaction isn't enough by itself, though. Under Postgres's default READ COMMITTED, if both people like each other at the same instant, each transaction checks for the other's like before the other has committed, and both see nothing. The function therefore takes a transaction-scoped advisory lock on the pair first, so the second swipe waits for the first to commit and then sees it. `tests/db/35_swipe_race.sh` reproduces this with two sessions and fails if the lock is removed.

**Why `service_role` only.** The score comes from `computeScore` on the server. If users could call `record_swipe` directly through PostgREST, they could pass any score, or swipe as someone else (the function takes `p_swiper` as a parameter). The server action checks the session, computes the score, and calls the function with the service-role client. `swipes` is readable only by the swiper (RLS), so nobody can see who liked them before a match.

**Legacy matches.** `matches` is unique on `(candidate_id, referrer_id)`. A pair with an old `pending` or `declined` row from the request/accept flow gets that row upgraded to `accepted` by `ON CONFLICT DO UPDATE` on a mutual like. With `DO NOTHING`, they would "match" but chat would stay locked.

**Why column grants for PII, not RLS.** RLS decides which *rows* you see. Profiles have to be readable across users (cards, chat headers), so row policies can't hide `email` and `phone`. Column privileges can: `authenticated` gets `SELECT` on every `profiles` column except those two, and `anon` gets none. Asking for `email` fails with `permission denied` instead of silently returning null, so a mistake shows up in testing. A user reads their own contact info through `get_my_contact()`, a definer function that returns only the `auth.uid()` row. A view would be the other option, but it would need its own RLS story, and every existing query on `profiles` would have to move to it.

Consequences in the app:
- `select("*")` on `profiles` from a user session now fails. The two places that did it (or read `phone`), `/onboarding` and `/admin/debug`, now use explicit columns or `get_my_contact()`.
- An upsert that includes `email`/`phone` fails too, because `ON CONFLICT DO UPDATE SET email = EXCLUDED.email` reads the column. Onboarding now upserts the public columns and writes email/phone with a plain `UPDATE`. `tests/db/20_privacy.sql` checks both.
- Users have no write grant on `matches` at all, so a participant can't write their own `ai_explanation` or flip a status.

## Backend hardening (phase 1)

Gate: `bash scripts/check-backend.sh` runs lint, typecheck, unit tests, DB tests, both gate scripts with their self-tests, the build with dummy Supabase env, and checks that `AUDIT.md` has a `## Gaps` section. `--self-test` proves the AUDIT check rejects a bad file. CI runs the same pieces in two jobs (`verify`, and `db`, which installs PostgreSQL 17 from the PGDG apt repo because the runner image ships a different major).

**Migrations in Supabase CLI format.** `supabase db push` only accepts `YYYYMMDDHHMMSS_name.sql` and uses the timestamp as the version. The old names (`0000b_`, two files both starting `0001_`) would have been rejected or collided. Every file was renamed with `git mv` to a timestamp that keeps the old apply order exactly; nothing was squashed. Renaming is safe only because no migration has been pushed to a live database yet, so no `supabase_migrations.schema_migrations` table records the old versions. Once something is pushed, files are append-only. `scripts/check-migrations.sh` enforces the name pattern and unique, strictly increasing versions; `--self-test` feeds it a bad name and a duplicate version and expects failure. `npx supabase init` created `supabase/config.jsonc` (the current CLI writes JSONC, not `config.toml`); it needs no Docker.

**Validation.** zod schemas live in `src/lib/validation/`, one file per domain (`profile`, `job`, `chat`, `discovery`, `match`, shared helpers in `common`). Every exported server action and input-taking API route calls `parse(schema, input)` first and returns `{ ok: false, error }` with a user-facing message; raw DB errors go to the server log only. Server actions are public HTTP endpoints, so TypeScript types on their parameters prove nothing at runtime. Strings are stored as plain text and React escapes them on render, so script-like input is kept as-is rather than "sanitised"; the tests check that.

**Why a DB CHECK as well as zod for chat length.** zod gives a friendly message before a round trip. The CHECK (`chat_messages` content 1..2000 after trim) is the rule that can't be skipped: a client with the anon key can still talk to PostgREST directly, and so can any future code path. Same reasoning as RLS: the app checks for UX, the database enforces.

**Chat.** `sendMessage(matchId, body)` is a server action that inserts with the *user's* session, not the service role, so RLS still decides who may post (participant of an accepted match, as themselves). The browser keeps its Realtime subscription for receiving. A migration creates the `supabase_realtime` publication if it is missing and adds `chat_messages` once; the older migration only added it when the publication already existed, which a fresh database doesn't have. `tests/db/70_realtime_publication.sql` checks `pg_publication_tables`.

**RLS coverage.** Every table in `public` has a `tests/db/6x_rls_*.sql` file that runs the same actions as anon, an outsider, the counterparty and the owner, and asserts exactly which reads and writes succeed, including that `email`/`phone` come back to nobody but the owner. `67_rls_storage_portfolios.sql` does the same for portfolio files in `storage.objects`. `scripts/check-rls-coverage.sh` boots the same harness and fails if any public table has RLS off or isn't named in a test; `--self-test` adds a table without RLS, then an untested one, and expects failure each time.

**Portfolio access decision.** Owner, plus referrers with an *accepted* match with that candidate. Before, any `matches` row counted, including old pending/declined ones.

**Dead schema removed.** `decisions`, the per-side match response columns and their trigger, and unused profile columns had no reader or writer. Deleting them is less to secure and test than keeping them.

**Races.**
- Mutual like at the same instant: per-pair `pg_advisory_xact_lock` in `record_swipe` (`35_swipe_race.sh`). Why not SERIALIZABLE: it would also be correct, but the losing transaction fails with a serialization error and every caller needs a retry loop. The advisory lock makes the second swipe wait a few milliseconds and then see the first, so no retry code exists anywhere. It locks only that pair, so unrelated swipes don't contend.
- Repeat swipe on the same person: upsert on `(swiper_id, target_id)`, one row, no error. Swiping on yourself is refused by the action and by `record_swipe` (`36_swipe_edges.sql`).
- Two people opening a new match at once both generate an AI explanation. The write is `update ... where ai_explanation is null`, so the first commit wins and the second reads back the stored text; both see the same explanation (`37_ai_explanation_race.sh`).

**Seed.** `seedDemoData` is idempotent: it finds existing demo users by their stable `@vouch-demo.test` emails, creates only missing ones, and upserts profiles and role rows by id. Seeded users have finished onboarding (role + role row). It creates no swipes or matches. `src/lib/seed/seed.test.ts` runs it twice against an in-memory fake admin client and asserts the second run inserts nothing.

## Local stack (phase 2): Supabase without Docker

One command starts it; keys and URLs land in `.env.e2e` (gitignored, generated on first `up`):

```bash
bash scripts/local-stack.sh up       # also: down | status | reset (reset = down + wipe the database)
```

**Why not `supabase start`.** The CLI runs every service as a Docker container, and the dev machine has no usable Docker socket (permission denied, no root). So the stack runs the same upstream programs as plain processes instead:

| Process | What | Port |
|---|---|---|
| Postgres 17 | `.tools/pg17` (or `/usr/lib/postgresql/17` in CI), data in `.tools/run/pgdata`, loopback TCP only, trust auth | 54322 |
| GoTrue (Supabase Auth) | Official release binary, pinned | 54331 (internal) |
| PostgREST | Official static binary, pinned | 54330 (internal) |
| Mailpit | Catches every email GoTrue sends; HTTP UI + API / SMTP | 54324 / 54325 |
| Gateway | `scripts/local-gateway.mjs`, `node:http` only, stands in for Kong | 54321 |

Same ports as `supabase start` for the gateway (54321), DB (54322) and mail UI (54324), so the app config is the familiar one (`NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`).

**Not run locally: Realtime and Storage.** Both are Elixir/Node services with their own databases and config that the CLI only ships as containers; neither is needed to test auth. What the UI does without them:
- Chat: messages are loaded on the server when the page renders, and a sent message is added from the server action's reply, so a conversation is complete after a reload. The Realtime subscription reports `CHANNEL_ERROR`/`TIMED_OUT` and the room shows "Live updates are unavailable. Reload to see new messages."
- Portfolio upload: the gateway has no `/storage/v1` route, the upload fails, and the form says file storage may be unavailable and the profile was not changed.

**How `up` works.** Binaries are downloaded once into `.tools/dl`, checked against the sha256 in `scripts/stack-versions.env` (a mismatch deletes the file and stops), and unpacked into `.tools/<name>-<version>`. The sha256 values were recorded from the GitHub release downloads on 2026-12-13 (trust on first use; none of the three projects publishes a signed checksum for these assets). On a fresh data dir it bootstraps once:

1. `scripts/stack/roles.sql`: the Supabase roles (`anon`, `authenticated`, `service_role` with `BYPASSRLS`, `authenticator` with `LOGIN` that PostgREST switches from, `supabase_auth_admin`) and an empty `auth` schema owned by `supabase_auth_admin`.
2. `auth migrate`: GoTrue creates its own `auth.users`, `auth.uid()` and the rest, exactly as on a hosted project. Nothing fake.
3. `scripts/stack/after-auth.sql`: auth grants, then `tests/db/supabase_base.sql` (storage stub, `supabase_realtime` publication, Supabase's default grants). `test:db` loads the same file from its shim, which adds a fake `auth` only there.
4. Every `supabase/migrations/*.sql` in order.

Each process starts under `setsid` with a pid file and log in `.tools/run/`; `down` kills each process group (Postgres gets SIGINT, its fast shutdown). `up` is idempotent: running services are left alone.

**Keys.** `scripts/stack/gen-env.mjs` makes a random 256-bit JWT secret and signs HS256 `anon` and `service_role` JWTs with `node:crypto`, the same shape as Supabase's legacy API keys. GoTrue signs user sessions with the same secret, and PostgREST verifies all of them with it.

**Gateway.** Like Kong in Supabase: `/auth/v1/*` goes to GoTrue and `/rest/v1/*` to PostgREST with the prefix stripped, and `apikey`/`Authorization` pass through untouched so PostgREST sees the caller's JWT. Like Kong's key-auth plugin it refuses requests whose `apikey` isn't the anon or service key (401 `Invalid API key`), except GoTrue's browser redirect endpoints (`/verify`, `/callback`, `/authorize`). It also serves `supabase/templates/*.html` at `/email/`, because GoTrue loads custom templates from a URL.

**Email.** GoTrue's SMTP points at Mailpit; `SITE_URL` is `http://localhost:3100`. Open http://127.0.0.1:54324 to read the mail. The hosted project uses the same template files through `auth.email.template` in `supabase/config.jsonc` (the current CLI writes `config.jsonc`, not `config.toml`; same keys).

## Auth flows (phase 2)

```
Sign up
  /signup form ──POST──▶ /auth/signup ── zod ──▶ supabase.auth.signUp ──▶ GoTrue ──SMTP──▶ mail
       ◀── 303 /signup?sent=1 ("Check your email")
  mail link {SITE_URL}/auth/confirm?token_hash=…&type=email
       ──GET──▶ /auth/confirm ──▶ verifyOtp({ type, token_hash }) ──▶ session cookies
       ◀── 303 safeNext(next) ?? /onboarding

Log in
  /login form ──POST──▶ /auth/login ──▶ signInWithPassword
       ok:  303 safeNext(next) ?? /candidate | /referrer | /onboarding (by role)
       err: 303 /login?error=invalid | unconfirmed | input

Forgot / reset
  /forgot-password ──POST──▶ /auth/forgot-password ──▶ resetPasswordForEmail
       ◀── 303 /forgot-password?sent=1   (always, account or not)
  mail link /auth/confirm?token_hash=…&type=recovery ──▶ verifyOtp ──▶ 303 /reset-password
  /reset-password ──POST──▶ /auth/reset-password ── zod (min 8, confirm matches) ──▶ updateUser ──▶ 303 /

Log out
  <form method=post action=/auth/logout> ──▶ signOut ──▶ 303 /login      (GET /auth/logout → 405)

Every page request: src/proxy.ts refreshes the session cookie.
  no session + protected prefix        → /login?next=<path>
  session, no role, protected page     → /onboarding (except /onboarding and /reset-password)
  session on /login or /signup         → role home
```

Decisions:

- **Forms posting to route handlers, not client-side `supabase.auth` calls.** The session lives in cookies the server sets (the `@supabase/ssr` pattern), zod runs on the server where it can't be skipped, and the pages work without JavaScript. Route handlers rather than server actions because each step is then a plain HTTP request with a fixed 303 `Location`, which the integration tests (and `curl`) can drive directly. Server actions check `Origin` for you; route handlers don't, so `src/lib/auth/form.ts` does: a POST whose `Origin` isn't this host gets 403. A request with no `Origin` is allowed, since browsers always send it on POST and a non-browser client has no victim cookies to ride.
- **verifyOtp with `token_hash` instead of the default `{{ .ConfirmationURL }}`.** The default link goes to GoTrue's `/verify`, which puts the session in a URL fragment for browser JavaScript to pick up; the server never sees it. With `token_hash` the link comes to our own `/auth/confirm`, the server exchanges it for a session and sets the cookie before the first page renders. It also works when the email is opened in a different browser from the one that signed up, which the PKCE `?code=` flow doesn't (it needs the code verifier cookie from the original browser). This is Supabase's documented SSR setup. The link is single-use; a reused or expired link lands on `/login?error=link`.
- **POST-only logout.** A GET logout can be triggered by any page that embeds `<img src="https://vouch…/logout">`. Logout is now a POST with the Origin check; the old `GET /logout` route is deleted and `GET /auth/logout` answers 405. The settings screen and the admin debug page use a form.
- **The same reset message for every email.** "If an account exists for that email, we sent a link." If the answer differed, anyone could test which emails have accounts. The integration test checks status, `Location` and body are byte-identical for a known and an unknown address, and that no mail goes to the unknown one. Signup does the same: GoTrue returns an obfuscated success for an existing email, and the page says "Check your email" either way. Remaining leak: response *timing* (sending mail takes longer); fixing that needs a queue, noted below.
- **`safeNext`** (`src/lib/auth/safeNext.ts`): `?next=` is only followed if it is a same-origin path. It rejects `//evil.com`, `/\evil.com` (browsers treat `\` as `/`), control characters, absolute URLs and `javascript:`, then re-parses against a dummy origin and checks the origin didn't change. Unit tests list each case.
- **Errors are codes, not text.** Redirects carry `?error=invalid` and the page maps known codes to fixed messages, so nothing from the URL is reflected into the page.
- **`middleware.ts` → `proxy.ts`**, the Next 16 name. The role check costs one `profiles` query per protected page load; fine at this size, and the alternative (role in a JWT custom claim) needs an auth hook.
- **`/api/health` reads `candidate_profiles`, not `profiles`.** `anon` has no grant on `profiles` (contact columns), so the old health check failed for every signed-out caller. It now heads a table `anon` may query; RLS returns zero rows, which still proves app → PostgREST → Postgres.

### Integration tests (`npm run test:integration`)

`tests/integration/auth.test.ts`, node:test, against the running stack and `next start -p 3100`. Gate: `bash scripts/check-auth.sh` runs `check-backend.sh`, `local-stack.sh reset` + `up`, `next build`, starts the app under `setsid`, waits for `/api/health` to say `ok`, runs the suite, and always tears down (trap kills the app's process group and runs `local-stack.sh down`). `--self-test` runs the suite with a wrong anon key and fails if the suite passes. CI job `auth` runs both, caching the downloaded binaries keyed on `scripts/stack-versions.env`.

What the 12 tests cover: GoTrue signup → Mailpit → `/auth/confirm` sets `sb-…-auth-token` and redirects to `/onboarding` (and the link is single-use); the `/signup` form path; unconfirmed login message; short password refused; wrong password; safe/unsafe `next`; forgot → Mailpit → recovery link → mismatch refused → new password works and the old one doesn't; identical forgot-password response for an unknown email; `/reset-password` needs a session; logout is POST only, refuses a cross-site Origin and clears the cookie; anon can't read `profiles.email` through the gateway (401, `42501`); the seed run twice leaves row counts unchanged.

## End-to-end tests (phase 3, Playwright)

### What is tested

Each journey is one file in `e2e/`. "Local" = passes in `scripts/check-e2e.sh` on the dev machine. "CI" = included in the `e2e` job of `.github/workflows/ci.yml`; the workflow passes actionlint but has **never run on GitHub** (the repo has no remote). "Live" = against a deployed app and hosted Supabase project: nothing has run there yet.

| Journey | Spec | Local | CI | Live |
|---|---|---|---|---|
| Candidate signup → confirm link from Mailpit → onboarding → deck shows a seeded referrer | `e2e/candidate-signup.spec.ts` | yes | yes (not yet run) | not run |
| Referrer signup → onboarding → profile edit: 101-char company shows the zod error, valid input survives a reload | `e2e/referrer-profile.spec.ts` | yes | yes (not yet run) | not run |
| Mutual match in two browser contexts: A likes B, B likes A → match drawer on B with both names and the template explanation; match in both lists; neither deck offers the other again | `e2e/match.spec.ts` | yes | yes (not yet run) | not run |
| Chat: A's message shows for A; B sees it after reload; empty and 2001-char messages show an error and are not stored | `e2e/chat.spec.ts` | yes | yes (not yet run) | not run |
| Chat without reload (Realtime), tagged `@live` | `e2e/chat.spec.ts` | skipped | skipped | needs Realtime: `E2E_LIVE=1` un-skips it, but the config still points at the local stack, so pointing it at a deployment is phase 5 work |
| Password reset: `/forgot-password` → Mailpit → `/reset-password` → old password refused, new one signs in; unknown email gets byte-identical text | `e2e/password-reset.spec.ts` | yes | yes (not yet run) | not run |
| Privacy: every response body A's browser receives on deck, matches and chat is recorded; B's (matched) and C's (in deck) email and phone never appear, while their names do | `e2e/privacy.spec.ts` | yes | yes (not yet run) | not run |
| Auth gates: logged out → `/login?next=…`; a candidate opening four `/referrer/*` pages ends up under `/candidate`; POST logout from settings ends the session | `e2e/auth-gates.spec.ts` | yes | yes (not yet run) | not run |
| Layout at 390x844: landing, login, signup, forgot, onboarding, and discover/matches/chat/profile/settings for each role. Full-page screenshot, no horizontal scroll, no `<img>` with `naturalWidth` 0 | `e2e/layout.spec.ts` | yes | yes (not yet run) | not run |

Every journey runs in two Playwright projects: `mobile` (390x844, `isMobile`, `hasTouch`) and `desktop` (1280x800). The layout spec forces 390x844 in both, so `desktop` checks a narrow desktop window. Last local run of the gate: 40 passed (8 journeys + 2 more layout tests, x2 projects, x2 repeats), 0 flaky.

### Running it locally

```bash
bash scripts/check-e2e.sh               # the gate: check-auth, actionlint, all journeys twice on both projects, screenshot list
bash scripts/check-e2e.sh --self-test   # proves the gate fails on a failing spec, an overflowing page, a broken image, a missing screenshot

npx playwright test                     # just the journeys; builds and starts the app itself
npx playwright test e2e/chat.spec.ts --project=mobile --headed
npx playwright show-report              # after a failure: trace and screenshot are attached
bash scripts/local-stack.sh down        # the stack keeps running after a plain `npx playwright test`
```

Screenshots land in `test-results/screens/<project>-<page>.png`. Needs Postgres 17 binaries (README "Database tests") and Playwright's Chromium: `@playwright/test` is pinned to 1.65.2 because that version uses the chromium-1255 build already in `~/.cache/ms-playwright`; on a fresh machine run `npx playwright install chromium`. The gate uses `actionlint` 1.7.12 and `shellcheck` 0.12.0 from `~/tools` (official static release binaries; sha256 `8aca8db9…a3d8` checked against actionlint's published checksums, shellcheck `28827970…c754` recorded on download since it publishes none). actionlint runs shellcheck on every `run:` block when it is on the PATH.

### How a run is put together

1. Playwright starts `webServer` first: `scripts/e2e-server.sh` runs `local-stack.sh up`, loads `.env.e2e`, **unsets `ANTHROPIC_API_KEY`**, runs `next build` and `next start -p 3100`. A production build because that is what ships, and dev mode compiles each route on first visit, which makes timing-based failures likely.
2. `e2e/global-setup.ts` truncates every `public` table and `auth.users` (cascading to sessions and identities) with `psql`, empties Mailpit, and calls the app's own `POST /api/seed` with `SEED_SECRET` (30 demo referrers and candidates). Before that it loads `.env.e2e` over the inherited environment, the same order `e2e-server.sh` uses, so a `SEED_SECRET` exported in your shell can't make the tests and the server disagree (that was a 401 from the seed in the first checker run). The seed is retried only on 5xx or network errors, and every attempt's status and body is logged as `[globalSetup] seed attempt N: ...`.
3. Specs run 4 workers locally, 2 in CI; files run in parallel.

Decisions:

- **Two browser contexts per two-person journey.** A context is a separate cookie jar, so A and B are two signed-in people like two phones. Doing both swipes in one context would need a logout between them and could not catch a bug where one session's state leaks into the other.
- **Setup through the API, the journey through the UI.** Users other than the signup journeys are made with GoTrue's admin API (`email_confirm: true`) and their profile rows are inserted with the service role; the chat, privacy and layout tests get their match from `record_swipe`, the same function the app calls. The signup UI is already tested by its own journeys, so repeating it in every test would only add minutes and failure points unrelated to the test. Only what the test is about goes through the browser.
- **Fixed emails, but one per test instance.** `<tag>.<project>.r<repeat>@example.com`: deterministic, so a failure names the same user every run, and parallel projects or `--repeat-each` never collide. globalSetup wipes users first, so there is nothing to delete.
- **A shared "topic" word puts a test's pair at the top of each other's deck.** The deck is sorted by score and other tests' users are in it too. `createUser` puts the same word in the candidate's skills, domains and intent role and in the referrer's preferences, which scores 1.0; an unrelated profile scores at most ~0.39. The match test can then click "Like Blake Referrer" without paging through cards.
- **Retries 0 everywhere.** A retry that passes hides a flaky test; the gate runs everything twice instead, and both runs must pass.
- **Realtime is tagged `@live` and skipped.** The local stack has no Realtime server, so "B sees it without reloading" can only pass against a hosted project. The chat test asserts what the local stack can prove (B sees it after a reload).
- **The privacy test records response bodies, not just API JSON.** Server components put data into the HTML and RSC payloads, and server actions answer in `text/x-component`, so all of them are captured. A positive control (B's and C's names do appear) shows the recording actually saw their data.
- **Layout assertions live in `e2e/layout-checks.ts`.** They use `expect.soft` so one overflowing page doesn't hide the screenshots of the rest, and they need no stack, so the gate's self-test runs them against a bare HTML page.
- **Generated output is not linted.** `eslint.config.mjs` ignores `playwright-report/`, `test-results/` and `.tools/`. Without that, the minified trace viewer in a previous run's report failed `npm run lint`, so the gate passed once and then failed every later run.
- **GoTrue timeouts while seeding.** GoTrue answers 504 once a request runs past `max_request_duration` (10s by default), and auth-js reports that as `AuthRetryableFetchError` with the message `{}`. On a loaded machine the bcrypt-heavy `createUser` calls in the 150-user seed sometimes crossed 10s, so check-auth failed with `Could not create candidate_88@vouch-demo.test: {}`. The local stack now sets `GOTRUE_API_MAX_REQUEST_DURATION=60s`. The seed retries 502/503/504 and no-response errors up to 3 times, and re-reads the user list before each retry because a create that timed out may already have been written. Errors include the HTTP status (`src/lib/seed/seed-retry.test.ts`).
- **npm on the PATH.** The gate runner calls the scripts with `PATH=/usr/bin:/bin`. On this machine npm lives in `/usr/local/bin`, so `~/tools/npm` and `~/tools/npx` are symlinks to `/usr/local/lib/node_modules/npm/bin/*-cli.js`, and `check-e2e.sh` already puts `~/tools` first. CI uses `actions/setup-node`, which needs none of this.
- **Teardown.** `e2e-server.sh` writes its pid to `.tools/run/app.pid`; Playwright spawns it detached, so that pid is its process group, and `check-e2e.sh`'s `EXIT` trap kills the group and runs `local-stack.sh down`. The gate also refuses to start if something already serves :3100, because Playwright would reuse that server (`reuseExistingServer` is on outside CI) and test an old build.

App bugs the specs found and fixed:

- Onboarding and referrer profile `<label>`s were not linked to their inputs (`htmlFor`/`id`), so screen readers didn't announce them and `getByLabel` couldn't find them.
- Chat: sending an empty message did nothing (disabled button, silent return), and a pasted message over 2000 characters was silently cut by `maxLength` and sent. The input now runs the same zod rule as `sendMessage` and shows its message ("Message can't be empty", "Message must be at most 2000 characters"); the server still checks.

## Stack

- Next.js (App Router), React, TypeScript, Tailwind
- Supabase Auth, Postgres, Storage, and Realtime
- Vercel can host the app. This repo does not deploy or change a live project on its own.

## How discovery and matching work (phase 2)

1. A person signs up, picks candidate or referrer during onboarding, and fills in `candidate_profiles` or `referrer_profiles`. Referrers can also post `jobs`.
2. `/candidate/discover` and `/referrer/discover` call the server action `getDeck()` (`src/lib/discovery/actions.ts`). It reads the signed-in user, their role profile, the ids they already swiped, and up to 200 of the newest opposite-role profiles (minus the swiped ones) with their role rows and, for referrers, their jobs. Everything is read with the user's own session, so RLS and the column grants apply.
3. `buildDeck()` (`src/lib/discovery/deck.ts`, pure, unit-tested) drops the viewer, anyone already swiped, anyone of the same role, anyone with `settings.profile_visible === false` and anyone without a role row (not onboarded; `record_swipe` would hit a foreign key). It scores each pair with `computeScore(candidate, referrer)`, sorts by score then id, and returns the top 20 cards. The card type has no email or phone field, and a test checks no card carries them.
4. Like or Pass calls `swipe(targetId, liked)`. It validates the input with zod, re-reads both profiles on the server, computes the score, and calls `record_swipe` with the service-role client. A reciprocal like returns `{matched: true, matchId}` and chat opens. Errors come back as `{error}` rather than exceptions, so the UI can show them.
5. Chat (`chat_messages`) is open only when `matches.status = 'accepted'`. Realtime delivers new messages when the table is in the `supabase_realtime` publication.

Referrer cards list the referrer's jobs (title, company) as context. Matching itself is person to person: new matches leave `job_id` null.

**Why scoring stays in TypeScript on the server.** `computeScore` already existed with tests. Porting it to SQL would mean two copies of the same rules that could disagree. Running it in a server action keeps it next to the code that uses it, and it's cheap: scoring 200 profiles is a few milliseconds. The limit is scale. The pool is capped at 200 newest profiles (marked with a `shortcut:` comment), and a large user base would need precomputed scores in the database.

**Why the client never sends a score.** The score is stored on the match and shown to both people and to the AI explanation later. If `swipe()` accepted a score, anyone could call the server action with `score: 1`. So `swipe()` takes only the target id and like/pass, loads both profiles itself, and computes the score. `record_swipe` can only be executed by `service_role`, so the browser can't call it through PostgREST either. The target is read with the user's session, so a guessed id for a hidden profile reads as "not available".

**The old intro/accept flow is gone.** `expressInterest`, `respondToMatch`, the referrer accept/decline actions, `MatchActions` and `generateMatches` were deleted. The seed no longer pre-creates pending matches; seeded people meet through the deck. Legacy `pending` or `declined` rows need no UI: they stay hidden (match lists show accepted matches only) until the pair likes each other, and then `record_swipe` upserts the existing row to accepted. The `decisions` table is no longer written.

**Referrers can now read visible candidates (migration 0007).** Before, a referrer could only read a candidate's `profiles` and `candidate_profiles` rows after a match existed, because in the old flow the candidate always went first. A referrer deck read with the user's session came back empty. 0007 mirrors the candidate-side policy: signed-in referrers can read candidates whose `profile_visible` isn't false. Email and phone stay hidden by the 0006 column grants. One trade-off: the RLS is row-level, so a referrer can also read a visible candidate's `portfolio_url`/`portfolio_path` columns. The portfolio *file* in Storage is still readable only by matched referrers.

**Column lists live in one place.** `src/lib/discovery/columns.ts` holds the column lists the deck reads. `tests/db/50_deck_queries.sql` runs those exact lists as a candidate and as a referrer to prove the grants and policies allow them, and `columns.test.ts` fails if the SQL file and the constants differ. A `select("*")` or a stray `email` would otherwise only fail at runtime.

## Project layout

- `src/app` — routes. Signed-out `/` is the landing page. Signed-in people go to `/candidate` or `/referrer`.
- `src/components/discovery` — `SwipeDeck`, `SwipeCard`, `MatchModal` and the pure `gesture.ts`.
- `src/lib/ai` — prompts, model client, fallbacks, cap, and the `actions.ts` server actions the UI calls.
- `src/lib/discovery` — deck building (`deck.ts`), the column lists it reads, and the `getDeck`/`swipe` server actions.
- `src/lib/matching` — the scorer and the status rule mirrored from SQL.
- `src/lib/supabase` — browser, server, and service-role clients.
- `supabase/migrations` — schema, `YYYYMMDDHHMMSS_name.sql`, applied in filename order. `20250101000300_vouch_mvp.sql` is an empty placeholder kept for order. Product tables and policies start in `20250101000700_jobs_chat_visibility.sql`.

## Local setup

1. Create a Supabase project, or run the Docker-free local stack with `bash scripts/local-stack.sh up` and copy `.env.e2e` to `.env.local` (see "Local stack"). Do not point this app at a production project unless you mean to.
2. Copy `.env.example` to `.env.local` and fill in the values.
3. Apply the SQL in `supabase/migrations` in filename order. In the dashboard, paste each file into the SQL editor. With the CLI, from this directory:

   ```bash
   supabase db push
   ```

4. Install and run:

   ```bash
   npm ci
   npm run dev
   ```

5. Open `/signup`, create a candidate and a referrer (two browsers or a private window), finish onboarding, post a job as the referrer, then like each other from `/candidate/discover` and `/referrer/discover`. The full checklist is under "Manual test" below.

`npm test` runs every `src/**/*.test.ts`: the scorer, the match-status rule, the deck builder, the column-list drift check, the AI module, the AI cache/cap decision and the swipe gesture math. `npm run lint`, `npm run typecheck`, and `npm run build` are the same checks as CI.

### Environment variables

| Name | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Browser and server | API URL, `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser and server | Public anon key |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Server only, optional | Runtime fallback if the public variables were not present at build time |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | Records swipes and matches (`record_swipe`), and creates demo users. Never expose it as `NEXT_PUBLIC_` |
| `SEED_SECRET` | Server only | Required header `x-seed-secret` for `POST /api/seed` |
| `DEMO_USER_PASSWORD` | Server only | Password for demo accounts. At least 8 characters. Not stored in git |
| `DEV_ADMIN_EMAILS` | Server only | Comma-separated emails allowed to open `/admin/seed` while signed in |

Next.js inlines `NEXT_PUBLIC_*` when it builds. Changing those in a host does not affect an already built deployment until you build again.

Email confirmation is on (`enable_confirmations: true` in `supabase/config.jsonc`). Signup shows "Check your email"; the link in the mail signs the person in and sends them to onboarding. See "Auth flows" below.

## AI features

The `src/lib/ai` module provides three server-side helpers:

- `explainMatch(candidate, referrer, breakdown)` — returns a 2-3 sentence explanation of why the pair fits, citing the score breakdown numbers.
- `suggestProfileEdits(profile, role)` — returns up to 3 short, specific edits to improve a profile for a target role.
- `suggestReplies(messages, myRole)` — returns 3 short reply options for a chat conversation.

All functions share the same privacy and resilience design:

**PII filter.** Every prompt builder runs `toSafeProfile` on input profiles, which keeps only an allow-listed set of keys (`role`, `full_name`, `headline`, `title`, `company`, `seniority`, `skills`, `interests`, `target_roles`, `years_experience`, `bio`). Email, phone, ids, settings, and any other fields are dropped before the prompt reaches the model.

**Deterministic fallbacks.** If `ANTHROPIC_API_KEY` is not set, or the API returns an error/timeout, each function falls back to a static template:
- `explainMatch` names the strongest breakdown component (e.g., "This match scores highest on role alignment (0.80)...").
- `suggestProfileEdits` returns generic tips for common missing fields (headline, fewer than 3 skills, bio).
- `suggestReplies` returns three fixed polite openers.

**Daily cap.** `underDailyCap(countToday, cap = 30)` is a pure helper. The server actions in `src/lib/ai/actions.ts` count today's (UTC) `ai_call` rows in `events` for the user and pass the count in.

**No extra dependencies.** The Anthropic call uses the global `fetch` with a 15 s timeout via `AbortSignal.timeout`. Tests inject a fake `fetchImpl` to avoid network I/O.

Environment variables (server-only, never `NEXT_PUBLIC_`):
- `ANTHROPIC_API_KEY` — required to enable live AI calls.
- `AI_MODEL` — optional, defaults to `claude-haiku-5-5`.
## UI design choices (phase 4)

**Swipe deck.** `SwipeDeck` is shared by `/candidate/discover` and `/referrer/discover`. The card is full width on a 375px phone and stops at 420px on desktop. It shows name, title/company/seniority, headline, up to six skill pills, the score as a percentage, and one "why" line built from the strongest part of the score breakdown. Referrer cards also list open jobs.

**Why pointer events and no animation library.** A swipe is one number: how far the finger moved sideways (`dx`). Pointer events cover mouse, touch and pen with one code path, and `setPointerCapture` keeps the move/up events coming even when the finger slides off the card. The card position is a CSS `transform` (`translateX` plus a small `rotate`), which the browser composites on the GPU, so no layout work happens while dragging. The spring back is a CSS transition. A library like framer-motion would add a dependency and bundle weight for something this small. The math lives in `src/components/discovery/gesture.ts` (`decide(dx, width)` and `transformFor(dx)`), so it's unit-tested without a browser. A drag commits only past 30% of the card width (strictly past it), which avoids accidental swipes from a tap or a scroll. `touch-action: pan-y` lets vertical scrolling still work on the card.

**Why buttons and arrow keys as well.** Gestures are invisible to screen readers and keyboard users, and some people can't drag reliably. The Pass and Like buttons have aria-labels with the person's name ("Like Priya Shah"), and ArrowLeft/ArrowRight do the same thing (ignored while typing in an input). All three paths call the same `commit()` function.

**Optimistic swipes.** The card leaves the deck as soon as you decide, and `swipe()` runs in the background. If it returns an error or the network fails, the card goes back on top and a sonner toast explains why. When three cards remain the deck calls `getDeck()` again and appends anyone new. Ids swiped this session are skipped, because a prefetch can race a swipe that hasn't been saved yet. A fetch that brings nobody new stops further prefetching, and an empty deck shows "You're all caught up".

**Reduced motion.** Transitions use Tailwind's `motion-safe:` variant, so with `prefers-reduced-motion` the card snaps back instead of animating, and chat autoscroll jumps instead of smooth-scrolling. Dragging still follows the finger, since that's direct manipulation rather than animation.

**Match drawer.** A mutual like opens a vaul bottom drawer (it reads as a native sheet on phones and is a Radix dialog underneath, so focus trapping and Escape work). It shows both names, the AI explanation, "Say hi" (to `/matches/<id>`) and "Keep swiping".

**Chat.** On mobile the input is fixed to the bottom with `env(safe-area-inset-bottom)` padding (the root layout sets `viewport-fit=cover` so iOS reports the inset), and the bottom nav hides inside a chat so the two don't stack. Own messages sit on the right, each message shows a time, the list autoscrolls on new messages, and Enter sends while Shift+Enter adds a newline (ignored during IME composition). The input is 16px so iOS doesn't zoom on focus. The Realtime channel is removed in the effect cleanup, so leaving the page unsubscribes.

**Navigation.** The mobile bottom nav has Discover, Matches and Profile for both roles, with `aria-current` and a visible focus ring in the theme accent. For referrers, Matches is `/referrer/dashboard` (now just their match list), and Post job is linked from there and from the desktop top bar. The old `/requests`, `/chats`, `/matches` and `/discover` routes redirect to the right page for the role.

## AI in the UI: why cached and capped

`src/lib/ai/actions.ts` has three server actions: `getMatchExplanation(matchId)`, `getProfileSuggestions()` and `getReplySuggestions(matchId)`.

- **Participant check.** Match-based actions read the match with the user's own Supabase client, so RLS decides whether it exists for them, and then also check the caller is the candidate or referrer on it. Inputs to the model are built from non-PII columns only and still pass through `toSafeProfile`.
- **Cache.** A match explanation describes a fixed score, so it's generated once and saved to `matches.ai_explanation` with the admin client (users have no update grant on that column). Both people see the same text, and reopening the chat costs nothing. Only real model output is cached; a template answer given while there's no key or the API failed isn't, so the real one can replace it later. Reply suggestions aren't cached because they depend on the latest messages.
- **Cap.** Every model call logs an `ai_call` event first (so parallel requests count), and each action counts today's (UTC) events before calling. Over 30, the action returns the template text rather than an error, because a missing suggestion shouldn't break chat. If the count itself fails, or there's no service-role key, it fails closed to the template.
- **The decision is pure.** `decideAi(cached, countToday)` in `src/lib/ai/decide.ts` returns `cached`, `capped` or `generate`, and `decide.test.ts` covers all three.
- **Spend.** The explanation and reply chips load after the page renders, so a slow model never blocks chat. Chips load once when a chat opens; the sparkle button fetches a fresh set. They fill the input and never send on their own.

## Manual test (two browsers, 375px wide)

Playwright covers these steps against the local stack (see "End-to-end tests"), except live Realtime delivery, real AI text and portfolio upload. Run this checklist against a hosted project before trusting a deploy. Use two browsers (or one normal and one private window), both with devtools device mode at 375px wide. Apply all migrations to a dev Supabase project and set `SUPABASE_SERVICE_ROLE_KEY`. Optionally set `ANTHROPIC_API_KEY` to see real AI text instead of templates.

1. **Signup.** Browser A: sign up at `/signup`. Browser B: sign up with another email. Confirm email if your project requires it.
2. **Onboarding.** A picks candidate and fills skills and target role. B picks referrer and fills company, title, roles and skills. B posts a job.
3. **Layout.** Both: the bottom nav shows Discover, Matches, Profile. Tab through it with a keyboard; every item shows a focus ring. Nothing scrolls sideways at 375px.
4. **Swiping.** A opens Discover and sees B's card with name, title/company, skill pills, a % score and a "why" line. Drag a little and let go: it springs back. Drag past about a third of the width: the card leaves. Try the Pass/Like buttons and the arrow keys. Turn on "reduce motion" in OS or devtools rendering settings and check the card snaps instead of animating.
5. **Error path.** Go offline in devtools, then Like a card. It comes back and a toast appears. Go back online.
6. **The match.** A likes B. B opens Discover, sees A, and likes A. B gets the match drawer with both names and an explanation line. Tap "Keep swiping" and it closes. Open Matches and the chat is listed. A's Matches list shows it after a reload.
7. **Chat in realtime.** Both open the chat. The explanation is at the top and is the same text in both browsers. A sends a message with Enter; B sees it without reloading, on the left, with a time. Shift+Enter makes a newline. Long conversations autoscroll, and the input stays pinned above the home-bar area.
8. **AI chips.** Three chips show above the input. Tapping one fills the input and does not send. Edit and send it. The sparkle button fetches a new set.
9. **Profile suggestions.** On each profile page, "Suggest improvements" lists up to three suggestions.
10. **Privacy.** In both browsers, open devtools → Network, filter by `supabase.co` and by the page's own requests (server action responses are `text/x-component`), and search response bodies for the other person's email and for `phone`. Neither should appear anywhere: deck, swipe, match, chat or AI responses.

## Checks for a live deployment

`GET /api/health` returns JSON and nothing else about the configuration:

- `{ "ok": true, "dbConnected": true }` when a query against `profiles` succeeds
- `{ "ok": false, "dbConnected": false, "reason": "not_configured" }` when the URL or anon key is missing or not a project API URL
- `"reason": "unreachable"` when the HTTP call to Supabase throws. A previous version surfaced this as `TypeError: fetch failed`
- `"reason": "query_failed"` when Supabase answered but the query failed

The route does not return the project URL, key material, whether the service-role key is set, or the database error string. The server log line `[health]` has the underlying message.

`TypeError: fetch failed` / `unreachable` is a network failure, not a wrong table or an RLS denial. Those come back as `query_failed`. On the host that serves the site, check:

1. `NEXT_PUBLIC_SUPABASE_URL` is the Project URL from Supabase → Project Settings → API. It must be `https://<ref>.supabase.co`. It must not be the Postgres connection string, the pooler host, the dashboard URL, or a URL that already includes `/rest/v1`.
2. `NEXT_PUBLIC_SUPABASE_ANON_KEY` is the anon key. The service-role key in that variable still would not, by itself, cause `fetch failed`.
3. The variables were present for the build that is currently deployed. If they were added later, redeploy.
4. The Supabase project is not paused.
5. From a network that should reach Supabase, `curl -I https://<ref>.supabase.co/auth/v1/health` returns a response. Compare that with the host’s function logs (`[health] unreachable` plus the driver message: DNS, TLS, or connection refused).
6. Apply every file in `supabase/migrations` on that project (`supabase db push`). Until the swipes table, `record_swipe`, the column grants and the deck policies exist, discover, names, portfolios, and chat will fail even if health is ok.
7. Set `SUPABASE_SERVICE_ROLE_KEY` on the server. Without it, health can still be ok, but swiping returns an error because `record_swipe` runs with the service role so a browser cannot forge the score.
8. Set `SEED_SECRET` before using `POST /api/seed`, and `DEMO_USER_PASSWORD` before seeding. The route no longer trusts an `x-admin-email` header.

## Known gaps

- `record_swipe` needs the candidate's `candidate_profiles` row and the referrer's `referrer_profiles` row to exist (foreign keys from `matches`). Onboarding creates both, so the deck should only show people who finished onboarding.
- `npm run test:db` runs against a shim of `auth`/`storage`. The local stack (`scripts/local-stack.sh`) applies the same migrations on top of GoTrue's real `auth` schema, and the integration suite exercises them through PostgREST, but neither is a hosted project. Run `supabase db push` against a dev project before trusting the policies in production.
- Realtime and Storage don't run in the local stack, so live chat delivery (the `@live` test) and portfolio upload are only testable against a hosted project.
- Forgot-password returns identical responses for known and unknown emails, but the known case takes longer (GoTrue sends the mail before answering). Closing that timing gap needs the mail sent from a background job.
- The score uses skills, domains, seniority, impact, and intent role. Jobs are shown on referrer cards but are not a score input.
- Full feature-by-feature status and open gaps: [AUDIT.md](AUDIT.md).
- The deck excludes swiped ids by putting them in the request URL. Past roughly a thousand swipes per user that URL gets too long, and the filter should move into SQL.
- A candidate has one match per referrer, not one per job.
- This workspace was not pointed at the live Supabase project, and the live site was not modified.
