# Vouch audit (phase 1, 2026-12-13; auth rows updated in phase 2, browser journeys in phase 3)

One row per feature. "Works end to end?" names the test that backs the claim.
Nothing has been run against a hosted Supabase project yet. Since phase 3,
"yes (E2E)" means a Playwright journey in `e2e/` drives it in Chromium through
a production build of Next.js and the local stack (GoTrue, PostgREST, Postgres
17, Mailpit), on a 390x844 phone project and a desktop project
(`scripts/check-e2e.sh`). Realtime and Storage are not in the local stack.

| Feature | Files | Server action/route | Validated input? | RLS-tested? | Works end to end? | Gap | Fixed in phase |
|---|---|---|---|---|---|---|---|
| Sign up | `src/app/signup/page.tsx`, `src/app/auth/signup/route.ts` | `POST /auth/signup` → `signUp` | yes, `SignUpSchema` (email, password 8..72) | n/a (auth schema) | yes: `tests/integration/auth.test.ts`; E2E `candidate-signup.spec.ts`, `referrer-profile.spec.ts` | Was a client call with no confirm route | 2 (fixed) |
| Email confirm | `src/app/auth/confirm/route.ts`, `supabase/templates/*.html` | `GET /auth/confirm` → `verifyOtp` | yes, `OtpTypeSchema`, `safeNext` | n/a | yes: integration; E2E signup journeys follow the Mailpit link in the browser | was missing | 2 (fixed) |
| Login | `src/app/login/page.tsx`, `src/app/auth/login/route.ts` | `POST /auth/login` → `signInWithPassword` | yes, `LoginSchema` | n/a | yes: integration (wrong password, unconfirmed, next); E2E every journey logs in through the form | No app-level rate limit; relies on GoTrue's | 2 (fixed) |
| Logout | `src/app/auth/logout/route.ts`, settings + admin debug forms | `POST /auth/logout` (GET → 405) | Origin check | n/a | yes: integration; E2E `auth-gates.spec.ts` (settings → Log Out → protected page redirects) | GET logout was CSRF-able; route deleted | 2 (fixed) |
| Password reset | `src/app/{forgot,reset}-password/page.tsx`, `src/app/auth/{forgot,reset}-password/route.ts` | `resetPasswordForEmail`, `updateUser` | yes, `ForgotPasswordSchema`, `ResetPasswordSchema` | n/a | yes: integration; E2E `password-reset.spec.ts` (forgot → Mailpit → reset → old fails, new works; unknown email same text) | Response timing still differs for known/unknown email | 2 (fixed) |
| Onboarding (candidate / referrer) | `src/app/onboarding/*` | `completeOnboarding` | yes, `OnboardingSchema` (`validation.test.ts`) | yes, `60_rls_profiles.sql`, `61_rls_role_profiles.sql` (role change refused) | yes (E2E): `candidate-signup.spec.ts`, `referrer-profile.spec.ts` | Labels were not linked to inputs (a11y) | 3 (fixed) |
| Candidate profile | `src/app/candidate/profile/*` | `updateCandidateProfile` | yes, `CandidateProfileSchema` | yes, `61_rls_role_profiles.sql` | partial: schema + RLS tests | none known | 1 |
| Portfolio upload / read | `src/app/candidate/profile/actions.ts`, `src/app/api/portfolio/signed-url/route.ts` | `uploadPortfolio`, `GET /api/portfolio/signed-url` | yes, `PortfolioFileSchema` (PDF, ≤10 MB), `CandidateIdSchema` | yes, `67_rls_storage_portfolios.sql` | partial: RLS test | Was owner-or-any-match; now owner + referrers with an **accepted** match (decision below) | 1 |
| Referrer profile | `src/app/referrer/profile/*` | `updateReferrerProfile` | yes, `ReferrerProfileSchema` | yes, `61_rls_role_profiles.sql` | yes (E2E): `referrer-profile.spec.ts` (zod error shown, saved values survive reload) | Labels were not linked to inputs (a11y) | 3 (fixed) |
| Post job | `src/app/referrer/post-job/*` | `createJob` | yes, `JobSchema` | yes, `65_rls_jobs.sql` | partial | none known | 1 |
| Deck (candidate / referrer) | `src/lib/discovery/{actions,deck,columns}.ts`, `src/app/*/discover` | `getDeck` | no input | yes, `50_deck_queries.sql`, `20_privacy.sql` | yes (E2E): `candidate-signup.spec.ts` (seeded referrer in deck), `match.spec.ts`; plus `deck.test.ts`, `50_deck_queries.sql` | Swiped ids go in the request URL; too long past ~1,000 swipes (`shortcut:` comment) | won't fix: far beyond demo scale; move the filter into SQL if it ever matters |
| Swipe / match | `src/lib/discovery/actions.ts`, `record_swipe` | `swipe` → `record_swipe` RPC | yes, `SwipeSchema`; self-swipe refused in the action and in SQL | yes, `63_rls_swipes.sql`, `30_swipes.sql` | yes (E2E): `match.spec.ts` (two contexts, no second swipe offered); race in `35_swipe_race.sh` | none known | 1 |
| Match modal + AI explanation | `src/components/discovery/MatchModal.tsx`, `src/lib/ai/*` | `getMatchExplanation` | yes, `MatchIdSchema` | yes, `62_rls_matches.sql` | yes (E2E, template text only): `match.spec.ts`; plus `ai.test.ts`, `decide.test.ts`, `37_ai_explanation_race.sh` | Two concurrent writers: was last-write-wins, now `where ai_explanation is null` | 1 |
| Matches list | `src/app/candidate/matches`, `src/app/referrer/dashboard` | server components, user session | no input | yes, `62_rls_matches.sql` | yes (E2E): `match.spec.ts` (both lists) | none known | 3 (done) |
| Chat send / receive (Realtime) | `src/app/matches/[matchId]/*` | `sendMessage` (new); Realtime subscription in `ChatRoom.tsx` | yes, `SendMessageSchema` (uuid, trimmed 1..2000) + DB CHECK | yes, `64_rls_chat_messages.sql`, `40_chat.sql` | yes (E2E) except live delivery: `chat.spec.ts` (send, other side after reload, empty/2001 refused); Realtime delivery is the skipped `@live` test | Was a browser-side insert with no length limit; empty send did nothing and long pastes were cut silently | 1, 3 (fixed) |
| AI profile + reply suggestions | `src/lib/ai/actions.ts`, `ProfileSuggestions.tsx`, `ChatRoom.tsx` | `getProfileSuggestions`, `getReplySuggestions` | yes (`MatchIdSchema`; profile takes no input) | yes, `66_rls_events.sql` (cap counts events) | partial: `ai.test.ts` | Daily cap is per user, not global | won't fix: per-user cap bounds cost for the demo; add a global budget before real traffic |
| Settings | `src/app/settings/page.tsx`, `src/features/settings/screen.tsx` | client `profiles.update({ settings })` | no; free-form jsonb from the browser | owner-only update covered by `60_rls_profiles.sql` | page loads and logout tested (E2E), toggles untested | Toggles are stored but nothing reads them; write bypasses zod | 2 (move to a server action or delete the toggles) |
| Admin seed (page) | `src/app/admin/seed/*` | `runSeed` | no client input; `DEV_ADMIN_EMAILS` allow-list | n/a (service role) | partial: `seed.test.ts` | Was not idempotent | 1 |
| `/api/seed` | `src/app/api/seed/route.ts` | `POST` | `x-seed-secret` header, constant-time compare; no body read | n/a | partial: `seed.test.ts` | Same seed code | 1 |
| `/api/health` | `src/app/api/health/route.ts` | `GET` | no input | n/a | yes: `check-auth.sh` waits for `ok:true` on the local stack | Read `profiles`, which anon can't, so it failed for signed-out callers; now reads `candidate_profiles` | 2 (fixed); live URL in 4 |
| Legacy redirects `/requests` `/post-job` `/portfolio` `/discover` `/chats` `/matches` `/profile` | `src/app/<name>/page.tsx`, `redirectForRole` | server redirect by role | no input | n/a | untested | Kept so old links land somewhere | open: no E2E yet |
| Middleware (`src/proxy.ts`) | `src/proxy.ts` | session refresh, `/login?next=`, role-less → `/onboarding` | `safeNext` on `next` | n/a | yes: integration (`/reset-password` without session) | Renamed to Next 16 `proxy.ts` | 2 (fixed) |

## Decisions recorded during the audit

- **Portfolio files**: readable by the owner and by referrers with an **accepted** match with that candidate. A referrer looking at someone they matched with is why the upload exists. Pending or declined rows don't count. Migration `20261213000300_portfolio_read_accepted_match.sql`, test `67_rls_storage_portfolios.sql`.
- **Dead schema deleted, not built for**: `public.decisions`, the per-side match response columns, their update policy and the `matches_guard_write` trigger. `record_swipe` is the only writer of matches. Migration `20261213000000_drop_dead_schema.sql`.

## Gaps

Fixed in phase 1 (this phase):
1. Migration names were invalid for the Supabase CLI (`0000b_`, two `0001_` files). Renamed to `YYYYMMDDHHMMSS_name.sql`, same order; `scripts/check-migrations.sh` guards it.
2. No input validation at server actions. zod schemas in `src/lib/validation/` now run first in every exported server action and input-taking API route.
3. Chat insert happened in the browser with no length limit. Now `sendMessage` server action + `chat_messages` length CHECK (1..2000).
4. Realtime publication: an older migration added `chat_messages` only if `supabase_realtime` already existed, so a fresh database silently got no chat events. The new migration creates the publication if missing and adds the table once; the test shim creates the publication like Supabase does.
5. Not every public table had an RLS test. Now `tests/db/60`–`67` cover each, and `scripts/check-rls-coverage.sh` fails on a table without RLS or without a test.
6. Portfolio read policy accepted any match row. Now accepted matches only.
7. AI explanation write was last-write-wins under concurrency. Now first-write-wins.
8. Seed was not idempotent. Now upserts on stable emails/ids, test proves a second run inserts nothing.
9. Dead tables/columns (`decisions`, match responses). Dropped.
10. DB tests were not in CI. New `db` job installs PostgreSQL 17 from PGDG.

Fixed in phase 2:
11. Password reset: `/forgot-password` + `/reset-password`, same message for every email.
12. `/auth/confirm` exchanges the email `token_hash` for a session with `verifyOtp`.
13. Logout is POST only (`/auth/logout`, Origin-checked); `GET /logout` deleted.
15. Local Supabase without Docker: `scripts/local-stack.sh` runs Postgres, GoTrue, PostgREST, Mailpit and a gateway; auth is tested end to end against it (`scripts/check-auth.sh`). Realtime and Storage still don't run locally.
19. `/api/health` failed for signed-out callers (anon can't read `profiles`).

Fixed in phase 3:
16. No browser E2E tests. Now 8 Playwright journeys plus a 390x844 layout check on every main page (`e2e/`, gate `scripts/check-e2e.sh`, CI job `e2e`).
20. Onboarding and referrer profile labels weren't linked to their inputs.
21. Chat: empty send failed silently; a paste over 2000 characters was truncated and sent without telling anyone.

Open:
14. Settings toggles write unvalidated jsonb from the browser and nothing reads them (planned for phase 2, not done: outside this phase's auth scope; next).
17. Nothing deployed; `/api/health` never hit on a live URL (phase 4).
18. Swiped-ids-in-URL limit and per-user-only AI cap (won't fix, reasons in the table).
22. Live Realtime chat delivery is only covered by the skipped `@live` test, and the CI `e2e` job has never run on GitHub (no remote).
24. Portfolio upload (Storage) and the legacy redirects have no E2E coverage.
25. README reads as a phase log; restructure it before the interview/deploy write-up.

Fixed in phase 3 rework (2026-12-22):
23. The gate passed only under `env -i`. globalSetup read `SEED_SECRET` from the caller's shell first, while `e2e-server.sh` sources `.env.e2e`, so an exported `SEED_SECRET` made `POST /api/seed` return 401. globalSetup now loads `.env.e2e` over the inherited env (same order as the server), retries the seed only on 5xx/network errors and logs every attempt's status and body. Proved by running the gate twice with a bogus `SEED_SECRET` exported.

## External review 2026-12-14 (summary, with responses)

The review said "On track: NO" for these reasons:
- Gate fails outside a scrubbed env (seed non-OK): fixed, gap 23.
- Stale server on :3100 reused (`reuseExistingServer`): `check-e2e.sh` already refuses to start if :3100 answers, so the gate always tests a fresh build.
- Realtime chat untested: still open, gap 22 (needs a hosted project, phase 5).
- CI never ran: still open, gap 22 (no remote by rule).
- Settings toggles unvalidated: still open, gap 14.
- Portfolio/legacy redirects without E2E: open, gap 24.
- README is a phase log: open, gap 25.
