
## Phase 1: Phase 1: Import code, swipe/match schema, PII privacy, local DB test harness (claude) 2026-12-12 00:37

DONE: All four steps are finished and committed in four commits. `npm run lint`, `typecheck`, `test`, `test:db` and `build` (with the dummy `NEXT_PUBLIC_SUPABASE_*` env) all exit 0.

**Things you should know first**

- **No Postgres server was installed.** `/usr/lib/postgresql/17/bin` only had client tools: no `initdb`, no `postgres`, and there was no sudo. I fetched the official Debian `postgresql-17` package with `apt-get download` (apt checks its signature) and unpacked it into `.tools/pg17`, which is gitignored. Nothing was installed system-wide. `test-db.sh` uses the system binaries if they exist, otherwise `.tools/`. The README has the two commands to recreate it.
- **The build failed at baseline.** `createServerSupabase()` read the config before calling `cookies()`, so `next build` tried to prerender `/onboarding` and `/admin/seed`, and both failed on the short dummy key. Calling `cookies()` first fixed it. The baseline table is in README under "Build status".
- **The privacy tests caught a real regression.** Onboarding's upsert reads `EXCLUDED.email` and `EXCLUDED.phone`, which needs SELECT on those columns. With the new grants, onboarding would have failed for every user. It now upserts the public columns and writes email/phone with a plain UPDATE.
- **PLAN.md is slightly wrong about the race.** It says one transaction removes the race when both people swipe at once. It doesn't: under Postgres's default isolation, two simultaneous mutual likes each miss the other's uncommitted swipe and no match is created. I added a per-pair advisory lock to `record_swipe` and a two-session test (`tests/db/35_swipe_race.sh`). With the lock removed, the test fails with `matched=f`. I didn't edit PLAN.md.

**Changes beyond what you specified**

- Two fixes to existing migrations so they apply to a fresh DB, neither of which affects an already-migrated one: `create extension vector` now runs only when pgvector is available (nothing uses it), and a policy that queried `matches` before that table existed moved below the table.
- Users can now update only `candidate_response` and `referrer_response` on `matches`. Otherwise a participant could write their own `ai_explanation`.
- The shim copies Supabase's default grants on `public`. Without them, the privacy tests would pass only because nobody could read anything.
- To check the tests can actually fail, I broke the migration on purpose. The PII revoke, the legacy-row upsert and the advisory lock each failed a test when removed. That exposed one weak fixture, which I fixed.
- The import commit also added the untracked `CLAUDE.md`, `PLAN_REVIEW.md` and `comprehension_report.md`.

RUN:
```bash
npm run test:db
npm run lint && npm run typecheck && npm test
NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=dummy npm run build
```

NEXT:
- **Phase 2** (deck plus `swipe()` server action). `record_swipe` needs both people to have role-profile rows (`candidate_profiles` / `referrer_profiles`), because of the foreign keys from `matches`. So the deck should only show people who finished onboarding.
- Before launch, run `supabase db push` against a dev Supabase project. The local shim isn't real Supabase, and Realtime authorization in particular isn't tested here.

I didn't remove `email`/`phone` from the TypeScript `profiles.Row` type, so the compiler won't catch a new `select("email")` from a user session. It only fails at runtime, which the DB tests cover for the queries that exist today.

## Phase 2: Phase 2: Server-side swipe deck and swipe actions for both roles (claude) 2026-12-12 04:54

DONE: Phase 2 is finished in four commits. Lint, typecheck, `npm test` (14 tests, 0 failures), `npm run test:db` and the build with the dummy env all exit 0. Lint still shows the same 3 warnings it had before I started. Nothing under `src/` imports the removed intro-request code.

**Things to look at first**

- **I added a migration you didn't ask for: `0007_referrer_deck_visibility.sql`.** Under the old RLS a referrer could only read a candidate's `profiles` and `candidate_profiles` rows after a match existed, because in the old flow the candidate always went first. So a referrer deck loaded with the user's session would always have been empty. 0007 does for referrers what the existing candidate-side policy does: they can read candidates whose `profile_visible` isn't false. Email and phone stay hidden by the 0006 column grants. When I ran `test:db` without 0007, `50_deck_queries.sql` failed with "saw 0", so the test does catch it.
  - **Trade-off:** a referrer can now read a visible candidate's `portfolio_url` and `portfolio_path` columns. The portfolio file in Storage is still readable only by matched referrers. This is documented in the README.
- **The seed no longer creates matches.** `generateMatches` was part of the old flow: it pre-created pending matches that no screen can resolve any more. It's deleted, and seeded people now meet through the deck. The `matchesInserted` line is gone from `/admin/seed`.
- **Match lists show accepted matches only.** That covers the candidate matches page and the referrer dashboard. Old pending rows stay hidden until the pair likes each other, and then `record_swipe` turns the existing row into an accepted match.

**How it fits together**

- **`buildDeck`** (`src/lib/discovery/deck.ts`) is a pure function, so its rules are unit-tested without a database. It also skips profiles with no role row, because `record_swipe` would fail on the foreign key.
- **`swipe()`** reads the target with the user's own session. A guessed id for a hidden profile comes back as "not available".
- **`computeScore`** now takes only the fields it reads. That lets rows loaded with explicit column lists type-check, with no `select("*")`.
- **One place for column lists.** They live in `src/lib/discovery/columns.ts`. `tests/db/50_deck_queries.sql` runs them as a candidate and as a referrer, and `columns.test.ts` fails if the SQL file and the constants differ.
- **Shared UI.** Both roles use one component, `src/components/discovery/DeckList.tsx`, with Like/Pass buttons. The referrer dashboard shows "Your matches" above the deck.

RUN:
```bash
npm run lint && npm run typecheck && npm test && npm run test:db
NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=dummy npm run build
```

NEXT:
- Phase 3, the AI module. Its prompt input can be built from `DeckCard`, which has no email or phone fields.
- Phase 4 replaces `DeckList` with the swipe UI and match modal. `swipe()` already returns `{matched, matchId}` for it.
- Run `supabase db push` with 0007 against a dev project before trusting it.

I didn't click through the pages against a real Supabase, so the UI is checked only by build, typecheck and tests. One known limit, marked with a `shortcut:` comment: swiped ids are sent in the request URL, which will get too long somewhere past about 1,000 swipes per user.

## Phase 3: Phase 3: AI module for match explanations, profile suggestions and reply suggestions (free) 2026-12-12 05:44

All checks pass. Let me provide the final summary.

**DONE:**
- `src/lib/ai/prompts.ts` — pure prompt builders with `toSafeProfile` PII filter (keeps only 11 allow-listed keys)
- `src/lib/ai/client-core.ts` — `complete()` calls Anthropic with 15s timeout, returns null on missing key/error/timeout, accepts injectable `fetchImpl`
- `src/lib/ai/client.ts` — thin `server-only` wrapper re-exporting `complete`
- `src/lib/ai/index.ts` — `explainMatch`, `suggestProfileEdits`, `suggestReplies` with deterministic fallbacks; defensive JSON/bullet parsing with 200-char truncation
- `src/lib/ai/limit.ts` — `underDailyCap(countToday, cap=30)` pure helper
- `src/lib/ai/ai.test.ts` — 32 tests covering PII absence, last-10 messages, no-key fallback, fetch shape, 500/error→null, JSON/bullet parsing, cap boundary
- `.env.example` — added `ANTHROPIC_API_KEY` and `AI_MODEL` (server-only)
- `README.md` — added "AI features" section documenting fallback, PII filter, daily cap
- `npm run lint` (0 errors), `npm run typecheck` (0 errors), `npm test` (32 pass)

**RUN:**
```bash
npm run lint && npm run typecheck && npm test
```

**NEXT:**
- Phase 4: wire `underDailyCap` to count today's `ai_call` events in the database; integrate `explainMatch` into match creation; add UI for profile suggestions and reply suggestions.


## Phase 4: Phase 4: Mobile-first swipe UI, match modal, chat and AI wiring (claude) 2026-12-12 09:35

**DONE:** Phase 4 is built in 8 commits. Lint, typecheck, test, test:db and build all exit 0 (40 tests, including 4 gesture tests and 4 for the AI decision). Lint still shows the 3 warnings that were there before this phase. I started the production server on a free port: `/` and `/login` both returned 200 and included the viewport meta tag, and I stopped the server afterwards. I didn't push or deploy anything.

- **Swipe deck:** `SwipeDeck` and `SwipeCard` are used on `/candidate/discover` and on a new `/referrer/discover` page. A drag only counts once it's more than 30% of the card width; shorter drags spring back. There are Pass/Like buttons with aria-labels and the left/right arrow keys work too. A swipe takes the card away straight away; if saving it fails, the card comes back and a toast explains why. More cards load when 3 are left, and there's an empty state. Animations turn off when the device asks for reduced motion. The drag math is in `gesture.ts`.
- **Match screen:** a mutual like opens a drawer (vaul) with both names, the AI explanation, "Say hi" and "Keep swiping".
- **AI:** the three server actions are in `src/lib/ai/actions.ts`. The choice between "use the saved explanation", "over today's limit" and "call the model" is a pure function, `decideAi()` in `decide.ts`, and its tests cover all three. Only real model output gets saved as a match's explanation. A template reply is never saved, so the real explanation can still replace it later. If the limit can't be counted, it falls back to the template rather than calling the model.
- **Chat:** the input stays at the bottom of the screen, clear of the iPhone home bar. It also has autoscroll, timestamps, Enter to send and Shift+Enter for a new line. Three suggested-reply chips fill the input and never send on their own. The realtime subscription is removed when you leave the page.
- **Navigation:** the mobile nav has Discover, Matches and Profile for both roles, with visible focus rings. The referrer dashboard is now just their match list. I also updated the welcome screens and the landing page, which still described the old request/accept flow.

Three decisions you may want to check:
- I hide the bottom nav inside a chat so it doesn't stack on top of the pinned input.
- Reply chips load once when a chat opens, plus a refresh button, rather than after every message. That keeps each user under the 30-calls-a-day limit.
- I deleted `DeckList`.

**RUN:**
```bash
export NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=dummy
npm run lint && npm run typecheck && npm test && npm run test:db && npm run build
npm run start   # then follow "Manual test (two browsers, 375px wide)" in README.md
```

**NEXT:**
- Nobody has clicked through the UI against a real Supabase project yet. Work through the README's 10-step checklist, especially realtime chat and the network-tab check for email and phone.
- The daily AI limit is per user, not across the whole app.
- Two people opening the same new match at the same moment could each trigger a model call. The last one saved wins.
- I left `BUILDLOG.md` uncommitted, since the phase runner was writing to it.

I ran `npx next start -p <port>`, which runs the same command as `npm run start` with a port added. I didn't test gestures on a real touch device.

## Phase 1: Phase 1: Audit, CLI-format migrations, zod validation, full RLS coverage, realtime publication, idempotent seed (claude) 2026-12-13 18:47

[stopped: error_max_turns] 

## Phase 1: Phase 1: Audit, CLI-format migrations, zod validation, full RLS coverage, realtime publication, idempotent seed (claude) 2026-12-13 21:44

Phase 1 is finished, and `bash scripts/check-backend.sh` exits 0. The earlier run had already committed the migration renames, the new migrations and the RLS/race tests. I kept those, committed its unfinished validation, chat and seed work after checking it passed, and added the audit, the backend gate script, the CI database job and the README updates.

DONE:
- **Commit `add1fd6`, validation:** zod schemas in `src/lib/validation/` (`common`, `profile`, `job`, `chat`, `discovery`, `match`) run first in every exported server action and in the API routes that take input. Bad input returns `{ ok: false, error }` with a plain message. `sendMessage` (match id must be a uuid, message trimmed to 1..2000 characters) inserts with the user's own session, so RLS still decides who can post, and `ChatRoom` now calls it. `seedDemoData` can be re-run safely (`src/lib/seed/seed.ts`): it looks users up by their fixed demo emails and upserts the rest.
- **Commit `58d42c4`, audit, gate, CI, README:**
  - `AUDIT.md` has a table with one row per feature, and a `## Gaps` section listing the 10 gaps fixed in this phase and 8 still open.
  - `scripts/check-backend.sh` runs the whole gate. Its `--self-test` checks that the AUDIT.md check rejects a missing file and a file without the `## Gaps` heading.
  - CI now has a second job, `db`, that installs PostgreSQL 17 from the PGDG apt repo and runs `test:db` plus the RLS-coverage gate and its self-test.
  - The README has a new "Backend hardening (phase 1)" section. It records the decisions and the reasons: the renames were safe because nothing has been pushed to a live database, why the database CHECK exists as well as zod, why the advisory lock instead of SERIALIZABLE, the portfolio access rule, the dead tables I deleted, and how the seed avoids duplicates. I also removed README text that still described the match-response columns I dropped.
- **Earlier commits, kept as they were:** the 14 migrations are renamed to `YYYYMMDDHHMMSS_name.sql` in the same order. New migrations drop the unused schema, add the chat length CHECK, put `chat_messages` in the realtime publication, and limit portfolio reads to the owner and referrers with an accepted match. `tests/db/60`–`67` cover RLS for every table, `70` checks the realtime publication, and `35`, `36` and `37` cover the races.
- **Gate output:**
  - Lint: 0 errors, 3 warnings that were already there.
  - Typecheck: clean.
  - Unit tests: 61 of 61 pass.
  - `test:db`: passed.
  - check-migrations: passed (14 files), self-test passed.
  - check-rls-coverage: passed, self-test passed.
  - Build: passes.
  - AUDIT check: passed, ending with "check-backend passed".

RUN:
```bash
cd /workspace/projects/vouch
bash scripts/check-backend.sh            # whole gate
bash scripts/check-backend.sh --self-test
npm run test:db                          # just the database tests
```

NEXT:
- **Phase 2:** password reset; an `/auth/confirm` route (the signup email link doesn't sign the user in today); turning the GET `/logout` into a POST, since any page can currently log users out; and the settings page, which writes unvalidated JSON straight from the browser into toggles nothing reads. These are AUDIT gaps 11–14.
- **Not proven against real Supabase:** the database tests use a stand-in for Supabase's `auth` and `storage` schemas, because Docker isn't available here. Run `supabase db push` against a dev project before trusting the policies in production.
- **CI hasn't run yet:** there's no git remote, so the new `db` job has never run on GitHub. The PGDG install step is written but untested.
- **Config file format:** `npx supabase init` wrote `supabase/config.jsonc`, not the `config.toml` the task names. That's what the current CLI produces, and I left it as is.
- **Uncommitted files:** I didn't commit `BUILDLOG.md`, `CLAUDE.md`, `PLAN*.md`, `plan.json` or `comprehension_report.md`. Those changes are from the runner or you, not me.
- **Not checked:** I didn't click through any page in a browser, and nothing was pushed or deployed. Swiped profile ids still go in the request URL (too long past roughly 1,000 swipes), and the daily AI limit is per user rather than app-wide. Both are left as "won't fix" in AUDIT.md, with reasons.

### Check `bash scripts/check-backend.sh`: PASS

```
ƒ /candidate/profile
├ ƒ /chats
├ ƒ /discover
├ ○ /login
├ ƒ /logout
├ ƒ /matches
├ ƒ /matches/[matchId]
├ ƒ /onboarding
├ ƒ /portfolio
├ ƒ /post-job
├ ƒ /profile
├ ƒ /referrer
├ ƒ /referrer/dashboard
├ ƒ /referrer/discover
├ ƒ /referrer/post-job
├ ƒ /referrer/profile
├ ƒ /requests
├ ○ /settings
└ ○ /signup


ƒ Proxy (Middleware)

○  (Static)   prerendered as static content
ƒ  (Dynamic)  server-rendered on demand


== check_audit AUDIT.md

check-backend passed

⚠ The "middleware" file convention is deprecated. Please use "proxy" instead. Learn more: https://nextjs.org/docs/messages/middleware-to-proxy
Browserslist: browsers data (caniuse-lite) is 12 months old. Please run:
  npx update-browserslist-db@latest
  Why you should do it regularly: https://github.com/browserslist/update-db#readme
```

## Phase 2: Phase 2: Docker-free local Supabase stack and auth flows (signup, confirm, login, logout, reset) (claude) 2026-12-13 21:57

Phase 2 is done: the full gate `scripts/check-auth.sh` passed twice under `env -i HOME=$HOME PATH=$PATH`, all 12 integration tests pass, and the wrong-key self-test fails the suite as it should. The new CI job has never actually run, because the repo has no remote.

**DONE:**
- **Local stack** (`scripts/local-stack.sh up|down|status|reset`): Postgres 17 on 127.0.0.1:54322, GoTrue v2.199.0, PostgREST v16.8, Mailpit v1.35.1, and a gateway on 54321 (`scripts/local-gateway.mjs`, `node:http` only).
  - Versions and sha256 are pinned in `scripts/stack-versions.env`. GoTrue publishes a Linux amd64 binary, so no Go build was needed.
  - Every process runs under `setsid` with a pid file and log in `.tools/run/`. `down` kills each process group, and no processes were left after either gate run.
  - GoTrue runs its own migrations and owns the real `auth` schema. Then `supabase/migrations` are applied in order.
  - Like Kong, the gateway rejects any key that isn't the anon or service key (401 "Invalid API key"). That is why the wrong-key self-test can fail.
  - The keys are HS256 JWTs signed with `node:crypto` into `.env.e2e`. `git check-ignore` confirms that file is ignored.
- **Shim split:** the storage stub, realtime publication and default grants moved to `tests/db/supabase_base.sql`. `test:db` and the stack both load it, and `test:db` still passes.
- **Auth flows:** `/signup`, `/auth/confirm` (calls `verifyOtp({ type, token_hash })`), `/login` (with a separate message for unconfirmed email), `/forgot-password` (same message whether the account exists or not), `/reset-password`, and logout.
  - Logout is POST-only at `/auth/logout`. GET returns 405, and the old `GET /logout` route is deleted. The settings and admin debug pages now use a form.
  - `safeNext` is covered by 15 rejection cases (`//evil.com`, `/\evil.com`, tab/newline tricks, absolute URLs, `javascript:`, `data:`…).
  - `middleware.ts` is renamed to Next 16's `proxy.ts`. Signed-out users on protected pages go to `/login?next=…`; signed-in users without a role go to `/onboarding`.
- **Bug found and fixed:** `/api/health` read `profiles`, which signed-out (anon) callers can't read, so it reported a failure for every signed-out caller. It now reads a table anon is allowed to query.
- **Without Realtime or Storage:** the chat room shows "Live updates are unavailable. Reload…", and a failed portfolio upload says file storage may be unavailable.
- **Output:**
  - Unit tests: `tests 83, pass 83, fail 0`.
  - `test:db passed`, and `check-backend passed`.
  - Integration: `tests 12, pass 12, fail 0`, then `check-auth passed`.
  - Self-test: 5 of 12 tests fail with `Invalid API key`, then `check-auth self-test passed`.
- **Commits:** `9063ba6` (stack), `c44c0cc` (auth), `0c3d9b9` (docs and CI). README covers the local stack, a text diagram of the auth flow, and the reasons for each choice. AUDIT.md rows are updated.

Choices that differ from the brief:
- **Route handlers instead of server actions.** Each auth form posts to a route handler that answers with a fixed 303 redirect, which `curl` and the tests can drive directly. Server actions check the request's Origin for you; route handlers don't, so `src/lib/auth/form.ts` adds that check.
- **Templates are referenced in `supabase/config.jsonc`, not `config.toml`.** The current Supabase CLI wrote `.jsonc` and the keys are the same. I also turned on `enable_confirmations` and set the minimum password length to 8 there.
- **The auth pages lost two touches.** The show-password toggle and the password-strength meter were client-only, and the pages are now plain server-rendered forms.

**RUN:**
```bash
cd /workspace/projects/vouch
env -i HOME=$HOME PATH=$PATH bash scripts/check-auth.sh      # full gate, ends "check-auth passed"
bash scripts/check-auth.sh --self-test                       # ends "check-auth self-test passed"
npm test                                                     # includes the safeNext tests
bash scripts/local-stack.sh up && bash scripts/local-stack.sh status   # then open http://127.0.0.1:54324 for mail
bash scripts/local-stack.sh down
```

**NEXT:**
- **CI is unverified.** The `auth` job is written but has never run on GitHub; the first push will tell us whether it works.
- **AUDIT item 14 is still open.** Settings toggles still write unvalidated data from the browser, and nothing reads them. It was outside this phase's auth scope.
- **One way to tell accounts apart remains.** Forgot-password answers more slowly for an email that has an account, because it sends the mail first. Closing that needs a background job, and it's noted in the README.
- **Realtime and Storage only work against a hosted project.** Live chat and portfolio upload can't be tested locally.
- **The sha256 pins are trust-on-first-use.** I recorded them from GitHub downloads, because none of the three projects publishes signed checksums for these files.
- **Running `check-auth.sh` rebuilds `.next/`** with the local-stack keys, so run your own `next build` again before using a different `.env`.

### Check `bash scripts/check-auth.sh`: PASS

```
  ✔ anon key cannot read profiles.email (3.823737ms)
  ✔ running the seed twice leaves row counts unchanged (12824.356794ms)
✔ data API through the gateway (12828.503369ms)
ℹ tests 12
ℹ suites 4
ℹ pass 12
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 15367.30735

check-auth passed
[stack] gateway stopped
[stack] gotrue stopped
[stack] postgrest stopped
[stack] mailpit stopped
[stack] postgres stopped

Browserslist: browsers data (caniuse-lite) is 12 months old. Please run:
  npx update-browserslist-db@latest
  Why you should do it regularly: https://github.com/browserslist/update-db#readme
Browserslist: browsers data (caniuse-lite) is 12 months old. Please run:
  npx update-browserslist-db@latest
  Why you should do it regularly: https://github.com/browserslist/update-db#readme
```

## Phase 3: Phase 3: Playwright journeys, phone-layout gate and CI workflow (claude) 2026-12-14 07:16

[stopped: error_max_turns] 

## Phase 3: Phase 3: Playwright journeys, phone-layout gate and CI workflow (claude) 2026-12-14 11:06

Phase 3 is done. The full gate `scripts/check-e2e.sh` exits 0, and its self-test shows it exits nonzero on broken input. Running the gate turned up one real bug, which I fixed in `eslint.config.mjs` and committed in `5d0ac78`.

The bug: `npm run lint` was checking the minified trace-viewer code in the previous run's `playwright-report/`. That gave 133 errors, so the gate passed once and failed every time after. ESLint now skips `playwright-report/`, `test-results/` and `.tools/`. The gate run that passed started with the old report still on disk, so the fix is tested.

**DONE:**
- **Already in place from the earlier attempt:** `@playwright/test` pinned at 1.65.2 (it uses the Chromium build already cached), `playwright.config.ts`, the global setup, `e2e/fixtures.ts`, and all 8 specs in `e2e/`, one journey per file. Its commit `8a97cb5` also fixed app bugs: onboarding and referrer-profile labels weren't linked to their inputs, an empty chat message did nothing, and a chat message over 2000 characters was cut off silently.
- **Finished and committed this session:**
  - `scripts/check-e2e.sh` (the gate, with `--self-test`) and the `e2e` CI job with browser caching and artifact upload on failure.
  - actionlint 1.7.12, a static binary in `~/tools`, now also runs in the CI `verify` job.
  - The README "What is tested" table, how to run E2E locally, why journeys use two browser contexts and set up users through the API, and the lint fix. AUDIT.md rows are updated.
- **Gate output** (`env -i HOME=$HOME PATH=$PATH bash scripts/check-e2e.sh`, exit 0):
  - `test:db passed`, `check-backend passed`, `check-auth passed` (12/12 integration tests).
  - actionlint clean.
  - `40 passed (1.9m)`: 10 tests (8 journeys, with the layout journey split into 3 tests) × 2 projects × `--repeat-each=2`, no retries. The `@live` test is filtered out.
  - `screenshots: 2 projects x 15 pages present in test-results/screens`. Each page was checked for horizontal scroll and broken images.
- **Self-test:** `check-e2e self-test passed`. The control test passes. A missing-text spec, a 600px element at 390px and a broken image each fail, and an empty screenshot folder fails the screenshot check.
- No stack or app processes were left running after the gate.

**RUN:**
```bash
cd /workspace/projects/vouch
env -i HOME=$HOME PATH=$PATH bash scripts/check-e2e.sh   # ends "check-e2e passed" (~6 min)
bash scripts/check-e2e.sh --self-test                     # ends "check-e2e self-test passed"
~/tools/actionlint                                        # no output = clean
npx playwright show-report                                # after a failure
ls test-results/screens/                                  # 30 PNGs
```

**NEXT:**
- **CI has never run.** There's no remote. actionlint passes on the workflow, but the PostgreSQL apt install and the Playwright cache step are unproven until the first push.
- **Live chat isn't tested.** The `@live` test (B sees the message without reloading) needs Realtime and a hosted project. `E2E_LIVE=1` turns it on, but the config still points at the local stack, so making it run against a deployment is phase 5 work.
- **Still untested:** portfolio upload (Storage isn't in the local stack) and real AI text (only the fallback text is checked).
- **Open AUDIT rows:** the settings toggles still write data from the browser without validation, and the legacy redirects have no E2E test.
- **Not committed:** BUILDLOG.md, CLAUDE.md, PLAN.md, PLAN_REVIEW.md, plan.json and comprehension_report.md have changes I didn't make, so I left them unstaged.

### Check `bash scripts/check-e2e.sh`: FAIL

```
k) throw new Error(`seed: ${seed.status} ${await seed.text()}`);
     |                         ^
  26 | }
  27 |
    at globalSetup (/workspace/projects/vouch/e2e/global-setup.ts:25:25)


Browserslist: browsers data (caniuse-lite) is 12 months old. Please run:
  npx update-browserslist-db@latest
  Why you should do it regularly: https://github.com/browserslist/update-db#readme
Browserslist: browsers data (caniuse-lite) is 12 months old. Please run:
  npx update-browserslist-db@latest
  Why you should do it regularly: https://github.com/browserslist/update-db#readme
[WebServer] Browserslist: browsers data (caniuse-lite) is 12 months old. Please run:
[WebServer]   npx update-browserslist-db@latest
[WebServer]   Why you should do it regularly: https://github.com/browserslist/update-db#readme
```
