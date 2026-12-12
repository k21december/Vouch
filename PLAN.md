# Vouch build plan

Source today: `/workspace/vouch-src/Vouch-cursor-finish-vouch-flow-dead` (Next.js 16 App Router, React 19, Tailwind 4, Supabase Auth/Postgres/Realtime/Storage, zod). It already has role onboarding, candidate/referrer profiles, jobs, a TS match scorer with node tests (`src/lib/matching/score.ts`), service-role match creation, and a realtime chat room gated on `matches.status = 'accepted'`. The current flow is "candidate requests intro, referrer accepts". This plan replaces that with mutual swiping and adds AI and privacy work.

All work happens in `/workspace/projects/vouch` (phase 1 copies the source in). Nothing gets deployed, pushed or published.

## Architecture

```
Browser (Next.js client components, mobile-first)
  SwipeDeck ──swipe()──▶ Server Action ──getUser()──▶ Supabase Auth
                              │ computeScore() (TS, unit-tested)
                              ▼ service-role rpc
                        record_swipe(swiper, target, liked, score)   ← SECURITY DEFINER, one transaction
                              │ insert swipe; if reciprocal like → insert match (status accepted)
                              ▼
  MatchModal ◀── { matched, matchId } ──┘
  ChatRoom ──insert──▶ chat_messages (RLS: participant of accepted match) ──Realtime──▶ other side
  AI chips ──Server Action──▶ src/lib/ai (server-only) ──fetch──▶ Anthropic Messages API
                                   └─ no key → deterministic template fallback; explanations cached on matches.ai_explanation
```

Components and the reason for each:

| Piece | Choice | Why (interview answer) |
| --- | --- | --- |
| Framework | Keep Next.js + Supabase | Already built and working; a rewrite buys nothing. Server Actions keep secrets on the server. |
| Swipes | New `swipes(swiper_id, target_id, liked, created_at)`, unique `(swiper_id, target_id)` | One row per decision. The unique key makes re-swipes idempotent. |
| Mutual match | `record_swipe` SQL function, `SECURITY DEFINER`, execute granted to `service_role` only | Checking "did they like me back" and inserting the match in one transaction removes the race where both people swipe at the same moment. Only the server can call it, so a client can't forge the score. |
| Scoring | Stays in TypeScript (`computeScore`), run server-side when building the deck and when matching | It's already tested. Porting to SQL would duplicate logic. Deck = pool of up to 200 unswiped, visible profiles of the opposite role, scored, top 20 returned. |
| Swipe visibility | `swipes` readable only by the swiper | Like Tinder: you can't see who liked you until you match. Avoids pressure and data leaks. |
| Privacy | Column-level grants: `revoke select on profiles from anon, authenticated` then `grant select (<non-PII columns>)`; own email/phone via `get_my_contact()` definer function | RLS filters rows, not columns. Column grants are the Postgres feature for "hide these fields from everyone except the owner", and a query for `email` fails loudly rather than silently returning null. |
| Chat | Existing `chat_messages` + Realtime, RLS: sender must be a participant of an accepted match | Already present; phase 1 adds tests that prove a non-participant can't read or write. |
| AI | `src/lib/ai/` with `explainMatch`, `suggestProfileEdits`, `suggestReplies`; plain `fetch` to the Anthropic Messages API, model `claude-haiku-5-5` (override with `AI_MODEL`) | No new dependency. Haiku is cheap and fast enough for short text. Inputs are built from non-PII fields only. Without `ANTHROPIC_API_KEY` it returns a template answer, so the app and tests run offline. Per-user daily cap (30 calls) counted in the existing `events` table. |
| Swipe UI | Pointer events + CSS transforms, buttons and arrow keys as alternatives | No animation library needed; keyboard/button paths keep it accessible. |
| DB tests | `scripts/test-db.sh`: `initdb` a temp Postgres 17 cluster, load a small Supabase shim (`auth.uid()` from `request.jwt.claims`, roles `anon`/`authenticated`/`service_role`, `storage` stubs, `supabase_realtime` publication), apply migrations, run `tests/db/*.sql` with `ON_ERROR_STOP` | No Docker or Supabase CLI on this machine. This tests the real SQL and policies on real Postgres. |

Data flow for one swipe: client calls `swipe(targetId, liked)` → server action verifies the session and role, loads both profiles, computes the score → admin client calls `record_swipe` → function inserts the swipe and, on a reciprocal like, inserts `matches` (both responses `accepted`) with `on conflict do nothing` → returns `{matched, matchId}` → client shows the match modal → chat page loads, AI explanation generated once and cached.

## Phases

Rubric: total = 2a + b + c + d, each 1–5. a = capability fit, b = cost to Krishaan (5 = free), c = runs unattended here, d = output testable here. Ties go to the cheaper engine.

Fixed per-engine scores used throughout:
- b (cost): free 5, lovable 4 (1,000 credits already paid for), claude 3 (plan credit), codex 2 (plan unclear, so possibly pay-as-you-go).
- c (unattended here): claude 5, free 4 (rate limits can stall long runs), codex 4 (installed, but auth/plan unconfirmed), lovable 1 (cloud builder, needs a browser and a person).
- d (testable here): claude 5, free 5, codex 5, lovable 2 (code lands in Lovable's cloud/GitHub sync; it would have to be pulled back to test, and the GitHub sync conflicts with "do not publish").

### Phase 1: Workspace import, swipe/match schema, PII privacy, DB test harness

| Engine | a | b | c | d | Total |
| --- | --- | --- | --- | --- | --- |
| claude | 5 | 3 | 5 | 5 | **23** |
| codex | 4 | 2 | 4 | 5 | 19 |
| free | 2 | 5 | 4 | 5 | 18 |
| lovable | 1 | 4 | 1 | 2 | 9 (also barred: not a front end) |

**Pick: claude.** Security-critical SQL across eight overlapping migrations plus a Postgres test shim is long multi-file reasoning, which is where the free models are weakest.

### Phase 2: Server-side deck and swipe actions for both roles

| Engine | a | b | c | d | Total |
| --- | --- | --- | --- | --- | --- |
| claude | 5 | 3 | 5 | 5 | **23** |
| free | 4 | 5 | 4 | 5 | 22 |
| codex | 4 | 2 | 4 | 5 | 19 |
| lovable | 1 | 4 | 1 | 2 | 9 (barred: back end) |

**Pick: claude.** It's well specified, but it replaces the old request/accept flow in several files and both roles, so one point of fit beats the cheaper engine by one.

### Phase 3: AI module (explanations, profile suggestions, reply suggestions)

| Engine | a | b | c | d | Total |
| --- | --- | --- | --- | --- | --- |
| free | 5 | 5 | 4 | 5 | **24** |
| claude | 5 | 3 | 5 | 5 | 23 |
| codex | 5 | 2 | 4 | 5 | 21 |
| lovable | 1 | 4 | 1 | 2 | 9 (barred: back end) |

**Pick: free.** A single isolated module with pure prompt builders and a mocked `fetch` is routine work any engine does fully, so the $0 engine wins.

### Phase 4: Mobile-first swipe UI, match modal, chat and AI wiring

| Engine | a | b | c | d | Total |
| --- | --- | --- | --- | --- | --- |
| claude | 5 | 3 | 5 | 5 | **23** |
| free | 3 | 5 | 4 | 5 | 20 |
| codex | 4 | 2 | 4 | 5 | 19 |
| lovable | 3 | 4 | 1 | 2 | 13 |

**Pick: claude.** Lovable is the UI specialist, but it generates Vite React rather than Next.js App Router with Server Actions, can't run here, and its GitHub sync would publish the repo. That puts its fit at 3. The free engine's fit is also 3 because this phase touches many routes at once.

## Risks

- **Migration drift.** `0000_create_profiles.sql` and `0001_init.sql` both create `profiles`. Phase 1 must prove a fresh database applies all migrations in order before adding anything.
- **Shim vs real Supabase.** The local shim imitates `auth.uid()` and the roles but isn't the real Supabase. Policies that pass here could still behave differently on hosted Supabase (Realtime authorization especially). Krishaan should run `supabase db push` against a dev project before any launch. This plan doesn't.
- **Column grants break `select *`.** Any existing `.select("*")` on `profiles` from a user session will start failing. Phase 1 must grep and fix every caller, and `npm run build` alone won't catch it, so phase 2's tests have to cover the profile reads.
- **AI cost and leakage.** Prompts must never include email/phone. Phase 3 adds a test that asserts this. The daily cap limits spend, but it's per user, not global.
- **No end-to-end browser test.** Without a running Supabase stack, the UI is checked by build, typecheck, lint and unit tests of the pure gesture/deck logic. Someone still needs to tap through it by hand on a phone-sized viewport.
- **Free engine rate limits.** Phase 3 might stall. If it does, rerun it. The prompt is self-contained.
- **Deck scaling.** Scoring up to 200 profiles in Node for each deck load is fine for a demo, but at real scale it should move to precomputed scores.
