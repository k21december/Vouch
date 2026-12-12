# Vouch build plan

Vouch is a job-referral marketplace. Candidates want an employee referral at a company, and referrers are employees willing to give one. Both sides swipe on each other's profiles. A mutual like opens a chat where they work out whether a referral makes sense. This plan belongs to Krishaan, who owns the project and pays for the coding agents below. The "Why" column is written so Krishaan can defend each choice in an interview.

Source today: `/workspace/vouch-src/Vouch-cursor-finish-vouch-flow-dead` (Next.js 16 App Router, React 19, Tailwind 4, Supabase Auth/Postgres/Realtime/Storage, zod). It already has role onboarding, candidate/referrer profiles, jobs, a TS match scorer with node tests (`src/lib/matching/score.ts`), service-role match creation, and a realtime chat room gated on `matches.status = 'accepted'`. The current flow is "candidate requests intro, referrer accepts". This plan replaces that with mutual swiping and adds AI and privacy work.

**Jobs.** Matching is person to person, not per job. Referrers keep posting jobs, and a referrer's jobs show on their card and their profile as context. `matches.job_id` stays in the schema but new matches leave it null. Making a match per job would multiply decks and swipes for no gain at demo scale.

All work happens in `/workspace/projects/vouch` (phase 1 copies the source in). Nothing gets deployed, pushed or published.

## Architecture

```
Browser (Next.js client components, mobile-first)
  SwipeDeck ──swipe()──▶ Server Action ──getUser()──▶ Supabase Auth
                              │ computeScore() (TS, unit-tested)
                              ▼ service-role rpc
                        record_swipe(swiper, target, liked, score, breakdown)  ← SECURITY DEFINER, one transaction
                              │ upsert swipe; if reciprocal like → upsert match (both responses accepted)
                              ▼
  MatchModal ◀── { matched, matchId } ──┘
  ChatRoom ──insert──▶ chat_messages (RLS: participant of accepted match) ──Realtime──▶ other side
  AI chips (tappable suggestion buttons) ──Server Action──▶ src/lib/ai (server-only) ──fetch──▶ Anthropic Messages API
                                   └─ no key → deterministic template fallback; explanations cached on matches.ai_explanation
```

Components and the reason for each:

| Piece | Choice | Why (interview answer) |
| --- | --- | --- |
| Framework | Keep Next.js + Supabase | Already built and working; a rewrite buys nothing. Server Actions keep secrets on the server. |
| Swipes | New `swipes(swiper_id, target_id, liked, created_at)`, primary key `(swiper_id, target_id)` | One row per decision. Re-swiping overwrites the row, so the DB allows a pass to become a like later. The deck hides anyone already swiped, so in the UI a pass is final. |
| Mutual match | `record_swipe` SQL function, `SECURITY DEFINER`, execute granted to `service_role` only | Checking "did they like me back" and inserting the match in one transaction removes the race where both people swipe at the same moment. Only the server can call it, so a client can't forge the score. |
| Match storage | Reuse the existing `matches` row: `score` and `breakdown` (from `computeScore`) are written there on match, `candidate_response` and `referrer_response` are both set to `accepted`, and the existing `guard_match_write` trigger derives `status = 'accepted'` | These columns and the trigger already exist (0001, 0005). The swipe row doesn't store a score because nothing reads it before a match. The match row does, because the chat header and the AI explanation use the breakdown. |
| Legacy matches | If a pair already has a `pending` or `declined` row from the old flow, a mutual like updates it to accepted instead of doing nothing | `matches` is unique on `(candidate_id, referrer_id)`. With `on conflict do nothing`, a pair with an old pending row would "match" but never unlock chat. The old accept/decline buttons go away. Remaining pending rows simply wait for a mutual swipe. |
| Scoring | Stays in TypeScript (`computeScore`), run server-side when building the deck and when matching | It's already tested. Porting to SQL would duplicate logic. Deck = pool of up to 200 unswiped profiles of the opposite role whose `settings.profile_visible` isn't false, newest first, scored, top 20 returned. |
| Swipe visibility | `swipes` readable only by the swiper | Like Tinder: you can't see who liked you until you match. Avoids pressure and data leaks. |
| Privacy | PII = `profiles.email` and `profiles.phone` (the only contact fields in the schema). Column-level grants: `revoke select on profiles from anon, authenticated` then `grant select (<non-PII columns>)`; own email/phone via `get_my_contact()` definer function | RLS filters rows, not columns. Column grants are the Postgres feature for "hide these fields from everyone except the owner", and a query for `email` fails loudly rather than silently returning null. |
| Chat | Existing `chat_messages` + Realtime. RLS on both select and insert: the user must be a participant of a match with `status = 'accepted'`, and on insert must also be the sender | Already present; phase 1 adds tests that prove a non-participant can't read or write. |
| AI | `src/lib/ai/` with `explainMatch`, `suggestProfileEdits`, `suggestReplies`; plain `fetch` to the Anthropic Messages API, model `claude-haiku-5-5` (override with `AI_MODEL`) | No new dependency. Haiku is cheap and fast enough for short text. Inputs are built from non-PII fields only. Without `ANTHROPIC_API_KEY` it returns a template answer, so the app and tests run offline. Per-user daily cap (30 calls) counted in the existing `events` table. Over the cap, the user gets the template answer, not an error. |
| Swipe UI | Pointer events + CSS transforms, buttons and arrow keys as alternatives | No animation library needed; keyboard/button paths keep it accessible. |
| DB tests | `scripts/test-db.sh`: `initdb` a temp Postgres 17 cluster, load a small Supabase shim (`auth.uid()` from `request.jwt.claims`, roles `anon`/`authenticated`/`service_role`, `storage` stubs, `supabase_realtime` publication), apply migrations, run `tests/db/*.sql` with `ON_ERROR_STOP` | No Docker or Supabase CLI on this machine. This tests the real SQL and policies on real Postgres. |

Data flow for one swipe: client calls `swipe(targetId, liked)` → server action verifies the session and role, loads both profiles, computes the score → admin client calls `record_swipe` → function inserts the swipe and, on a reciprocal like, upserts `matches` with both responses `accepted`, plus score and breakdown (the trigger sets `status`) → returns `{matched, matchId}` → client shows the match modal → chat page loads, AI explanation generated once and cached.

## Phases

Each phase is one self-contained task handed to an AI coding agent (an "engine"), using the prompt stored for that phase in `plan.json`. Phases run in order, because each builds on the previous one's commits. After each phase, Claude Code in this repo reruns that phase's `done_when` checks from `plan.json` and reads the diff before the next phase starts. Krishaan reviews the result and approves the merge. A phase that fails its checks gets rerun or fixed before moving on.

Engines:
- **claude**: Claude Code (Opus) running in this workspace.
- **codex**: OpenAI Codex CLI, installed here.
- **free**: a free-tier model behind a CLI coding agent (e.g. opencode with a free OpenRouter model). It is called "free" because the only thing the rubric relies on is its cost and rate limits.
- **lovable**: Lovable, a browser-based app builder. It may only do front-end work, so it is barred from phases 1–3.

Rubric: total = 2a + b + c + d, each 1–5. a = capability fit, b = cost to Krishaan (5 = free), c = runs unattended here, d = output testable here. Ties go to the cheaper engine. Fit counts double, so one point of fit is worth two points of cost.

Fixed per-engine scores used throughout:
- b (cost): free 5, lovable 4 (1,000 credits already paid for), claude 3 (plan credit), codex 2 (plan unclear, so possibly pay-as-you-go).
- c (unattended here): claude 5, free 4 (rate limits can stall long runs), codex 4 (installed, but auth/plan unconfirmed), lovable 1 (cloud builder, needs a browser and a person).
- d (testable here): claude 5, free 5, codex 5, lovable 2 (code lands in Lovable's cloud/GitHub sync; it would have to be pulled back to test, and the GitHub sync conflicts with "do not publish").

### Phase 1: Workspace import, swipe/match schema, PII privacy, DB test harness

Delivers: the source copied in and building; `scripts/test-db.sh` with the Supabase shim; existing migrations fixed so the eight existing files (0000 to 0005, two of which duplicate `profiles`) apply to a fresh DB; new migration `0006_swipes_privacy.sql` (swipes, `record_swipe`, column grants, `get_my_contact`, `matches.ai_explanation`); every `select *`/email/phone read on `profiles` from a user session replaced; DB tests for privacy, swipes and chat RLS.
Done when: `npm run test:db`, lint, typecheck, `npm test` and build all pass.

| Engine | a | b | c | d | Total |
| --- | --- | --- | --- | --- | --- |
| claude | 5 | 3 | 5 | 5 | **23** |
| codex | 4 | 2 | 4 | 5 | 19 |
| free | 2 | 5 | 4 | 5 | 18 |
| lovable | 1 | 4 | 1 | 2 | 9 (also barred: not a front end) |

**Pick: claude.** Security-critical SQL across eight overlapping migrations plus a Postgres test shim is long multi-file reasoning, which is where the free models are weakest.

### Phase 2: Server-side deck and swipe actions for both roles

Delivers: pure `buildDeck`, `getDeck()` and `swipe()` server actions, the old intro-request/accept code replaced for both roles, unit tests for the deck, and a DB test proving the deck's column lists work under the phase 1 grants.
Done when: those tests plus everything from phase 1 pass, and nothing imports the removed request actions.

| Engine | a | b | c | d | Total |
| --- | --- | --- | --- | --- | --- |
| claude | 5 | 3 | 5 | 5 | **23** |
| free | 4 | 5 | 4 | 5 | 22 |
| codex | 4 | 2 | 4 | 5 | 19 |
| lovable | 1 | 4 | 1 | 2 | 9 (barred: back end) |

**Pick: claude.** It's well specified, but it replaces the old request/accept flow in several files and both roles, so it edges out the cheaper engine. Claude's +1 fit (worth +2) cancels its −2 on cost, and its +1 on running unattended puts it one point ahead.

### Phase 3: AI module (explanations, profile suggestions, reply suggestions)

Delivers: `src/lib/ai/` (prompt builders with a non-PII allow-list, `fetch` client, template fallbacks, cap check) with tests, including one asserting no email/phone reaches a prompt. No database or UI code.
Done when: `npm test`, typecheck and lint pass and `package.json` dependencies are unchanged.

| Engine | a | b | c | d | Total |
| --- | --- | --- | --- | --- | --- |
| free | 5 | 5 | 4 | 5 | **24** |
| claude | 5 | 3 | 5 | 5 | 23 |
| codex | 5 | 2 | 4 | 5 | 21 |
| lovable | 1 | 4 | 1 | 2 | 9 (barred: back end) |

**Pick: free.** A single isolated module with pure prompt builders and a mocked `fetch` is routine work any engine does fully, so the $0 engine wins.

### Phase 4: Mobile-first swipe UI, match modal, chat and AI wiring

Delivers: swipe deck UI, match modal, chat polish, AI server actions (cache, cap, participant check) wired into chat, the match modal and profile forms, and the bottom nav. Starts only after phase 3 passes its checks, because it imports `src/lib/ai`.
Done when: all checks pass, `npm run start` serves `/` and `/login`, and README has the manual two-browser checklist.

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
- **Free engine rate limits.** Phase 3 might stall. If it does, rerun it, since its prompt in `plan.json` is self-contained. If it fails twice, hand it to claude. Phase 4 waits either way.
- **Deck scaling.** Scoring up to 200 profiles in Node for each deck load is fine for a demo, but at real scale it should move to precomputed scores.
