# Vouch audit (phase 1, 2026-12-13)

One row per feature. "Works end to end?" names the test that backs the claim.
Nothing has been run against a real Supabase project yet, so no row is proven
through browser → Next.js → Supabase. The best evidence today is a unit test
(`npm test`) or a DB test (`npm run test:db`, real Postgres 17 with the
migrations applied). Browser journeys come with Playwright in phase 3.

| Feature | Files | Server action/route | Validated input? | RLS-tested? | Works end to end? | Gap | Fixed in phase |
|---|---|---|---|---|---|---|---|
| Sign up | `src/app/signup/page.tsx` | client `supabase.auth.signUp` | Browser `required` fields only; GoTrue checks the password | n/a (auth schema) | untested | `emailRedirectTo` points at `/onboarding` with no code/token exchange, so the confirm link does not sign the user in | 2 |
| Email confirm | none | none | n/a | n/a | untested | No `/auth/confirm` route to call `verifyOtp` / `exchangeCodeForSession` | 2 |
| Login | `src/app/login/page.tsx` | client `signInWithPassword` | GoTrue | n/a | untested | No server-side rate limit beyond Supabase's own | 2 |
| Logout | `src/app/logout/route.ts`, `src/features/settings/screen.tsx` | `GET /logout` | n/a | n/a | untested | GET signs out, so any page can log a user out with `<img src=/logout>` (CSRF) | 2 (POST form / server action) |
| Password reset | none | none | n/a | n/a | untested | Missing: no "forgot password" page, no update-password page | 2 |
| Onboarding (candidate / referrer) | `src/app/onboarding/*` | `completeOnboarding` | yes, `OnboardingSchema` (`validation.test.ts`) | yes, `60_rls_profiles.sql`, `61_rls_role_profiles.sql` (role change refused) | partial: schema + RLS tests | none known | 1 |
| Candidate profile | `src/app/candidate/profile/*` | `updateCandidateProfile` | yes, `CandidateProfileSchema` | yes, `61_rls_role_profiles.sql` | partial: schema + RLS tests | none known | 1 |
| Portfolio upload / read | `src/app/candidate/profile/actions.ts`, `src/app/api/portfolio/signed-url/route.ts` | `uploadPortfolio`, `GET /api/portfolio/signed-url` | yes, `PortfolioFileSchema` (PDF, ≤10 MB), `CandidateIdSchema` | yes, `67_rls_storage_portfolios.sql` | partial: RLS test | Was owner-or-any-match; now owner + referrers with an **accepted** match (decision below) | 1 |
| Referrer profile | `src/app/referrer/profile/*` | `updateReferrerProfile` | yes, `ReferrerProfileSchema` | yes, `61_rls_role_profiles.sql` | partial | none known | 1 |
| Post job | `src/app/referrer/post-job/*` | `createJob` | yes, `JobSchema` | yes, `65_rls_jobs.sql` | partial | none known | 1 |
| Deck (candidate / referrer) | `src/lib/discovery/{actions,deck,columns}.ts`, `src/app/*/discover` | `getDeck` | no input | yes, `50_deck_queries.sql`, `20_privacy.sql` | partial: `deck.test.ts`, `50_deck_queries.sql` | Swiped ids go in the request URL; too long past ~1,000 swipes (`shortcut:` comment) | won't fix: far beyond demo scale; move the filter into SQL if it ever matters |
| Swipe / match | `src/lib/discovery/actions.ts`, `record_swipe` | `swipe` → `record_swipe` RPC | yes, `SwipeSchema`; self-swipe refused in the action and in SQL | yes, `63_rls_swipes.sql`, `30_swipes.sql` | partial: `35_swipe_race.sh`, `36_swipe_edges.sql` | none known | 1 |
| Match modal + AI explanation | `src/components/discovery/MatchModal.tsx`, `src/lib/ai/*` | `getMatchExplanation` | yes, `MatchIdSchema` | yes, `62_rls_matches.sql` | partial: `ai.test.ts`, `decide.test.ts`, `37_ai_explanation_race.sh` | Two concurrent writers: was last-write-wins, now `where ai_explanation is null` | 1 |
| Matches list | `src/app/candidate/matches`, `src/app/referrer/dashboard` | server components, user session | no input | yes, `62_rls_matches.sql` | untested in a browser | none known | 3 (E2E) |
| Chat send / receive (Realtime) | `src/app/matches/[matchId]/*` | `sendMessage` (new); Realtime subscription in `ChatRoom.tsx` | yes, `SendMessageSchema` (uuid, trimmed 1..2000) + DB CHECK | yes, `64_rls_chat_messages.sql`, `40_chat.sql` | partial: `70_realtime_publication.sql` | Was a browser-side insert with no length limit, publication not in a migration | 1 |
| AI profile + reply suggestions | `src/lib/ai/actions.ts`, `ProfileSuggestions.tsx`, `ChatRoom.tsx` | `getProfileSuggestions`, `getReplySuggestions` | yes (`MatchIdSchema`; profile takes no input) | yes, `66_rls_events.sql` (cap counts events) | partial: `ai.test.ts` | Daily cap is per user, not global | won't fix: per-user cap bounds cost for the demo; add a global budget before real traffic |
| Settings | `src/app/settings/page.tsx`, `src/features/settings/screen.tsx` | client `profiles.update({ settings })` | no; free-form jsonb from the browser | owner-only update covered by `60_rls_profiles.sql` | untested | Toggles are stored but nothing reads them; write bypasses zod | 2 (move to a server action or delete the toggles) |
| Admin seed (page) | `src/app/admin/seed/*` | `runSeed` | no client input; `DEV_ADMIN_EMAILS` allow-list | n/a (service role) | partial: `seed.test.ts` | Was not idempotent | 1 |
| `/api/seed` | `src/app/api/seed/route.ts` | `POST` | `x-seed-secret` header, constant-time compare; no body read | n/a | partial: `seed.test.ts` | Same seed code | 1 |
| `/api/health` | `src/app/api/health/route.ts` | `GET` | no input | n/a | untested | none | 4 (smoke-test on the live URL) |
| Legacy redirects `/requests` `/post-job` `/portfolio` `/discover` `/chats` `/matches` `/profile` | `src/app/<name>/page.tsx`, `redirectForRole` | server redirect by role | no input | n/a | untested | Kept so old links land somewhere | 3 (E2E covers one) |
| Middleware | `src/middleware.ts` | session refresh, protected prefixes, auth-page bounce | n/a | n/a | untested | Next 16 renamed `middleware.ts` to `proxy.ts`; still works, build prints "Proxy (Middleware)" | won't fix now: rename is cosmetic, do it with the auth work if touched |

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

Open:
11. No password reset flow (phase 2).
12. No `/auth/confirm` route; signup confirmation link doesn't exchange the token (phase 2).
13. Logout is a GET route, CSRF-able (phase 2).
14. Settings toggles write unvalidated jsonb from the browser and nothing reads them (phase 2).
15. No local Supabase stack: Docker is unavailable on the dev machine, so `supabase start` can't run; DB tests use a shim of `auth`/`storage` instead (phase 2 decides how to get a real stack).
16. No browser E2E tests of any journey (phase 3).
17. Nothing deployed; `/api/health` never hit on a live URL (phase 4).
18. Swiped-ids-in-URL limit and per-user-only AI cap (won't fix, reasons in the table).
