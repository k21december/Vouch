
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
