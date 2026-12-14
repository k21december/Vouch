# Stage 6: Comprehension test of PLAN.md

Reviewer: `egm:egm-comprehension`, fresh context. It read PLAN.md only, with no Goldfish context.
Split used: FeatureRange 1..43, DetailedRange 44..135 (`## Phases and engine choice`). PLAN.md has no standard implementation-plan header, so the split is inferred.

## What this proposes

Vouch is a job-referral app where candidates and referrers swipe on each other. A mutual like creates a match, and matched pairs can chat. An earlier plan already built the swipe logic, privacy controls, an AI module, the swipe UI and chat. This plan finishes the project in five phases:

1. An audit, CLI-compatible migrations, zod validation and full RLS test coverage.
2. A local Supabase stack that runs without Docker, plus the missing auth flows (email confirm, password reset, POST logout).
3. Playwright journeys at phone size, and CI jobs for the DB and end-to-end tests.
4. A production deploy to Supabase and Vercel, followed by a live smoke test.
5. A README whose claims are checked against real test runs.

Each phase is assigned to an "engine" using a weighted rubric. Claude wins every phase.

## How the existing system works, per this document

The app uses Next.js 16 server actions with zod validation. These talk to Supabase with the user's own JWT, so Postgres RLS and column grants control what each user can see. Swipes go through `record_swipe()`, which takes an advisory lock on the pair so a simultaneous mutual like produces exactly one match. Match explanations come from Anthropic, are cached on the match row, and have a daily cap. Chat messages reach the other user through Realtime `postgres_changes`, filtered by RLS.

Tests today are 40 unit tests, which CI runs, and a DB suite on a throwaway Postgres 17 with a Supabase shim, which CI does not run. Nothing has been deployed, there is no git remote, and Docker can't be used on this machine.

Caveat from the reviewer: lines 15-42 don't separate current state from target state cleanly (finding 2).

## Findings

Findings 4 and 5 were rechecked against the tables after the review, and both hold.

### Major

1. **Lines 39, 84: "the 8 journeys listed in the prompt."** That prompt isn't in the document, so a reader can't tell what phase 3 must cover or when it's finished. List the 8 journeys in the plan.
2. **Lines 17-42: the architecture diagram and test table mix existing and planned parts without saying which is which.** Examples: `/auth/confirm` (line 11 says it doesn't exist yet), `sendMessage` (added in phase 1, line 56, yet line 30 says chat "goes through" it), "auth integration" and "Playwright" in the test table, and `test:db` proving the "realtime publication" that phase 1 only adds. Label the section as the target state, or mark each item.
3. **Lines 46-52: "engine" is never defined.** The same goes for "free" (which tool or model?), "runs", "turn limits", "plan credit", and who decided Lovable is front-end only. The rubric also has no scale direction (that higher b means cheaper) and no anchors for what 1 or 5 means.
4. **The "free" totals are 2 points low in every phase table.** Under Total = 2a+b+c+d they should be 14/14/16/13/16, but the tables say 12/12/14/11/14. Winners don't change. *Verified.*
5. **Line 124: the tie-break claim doesn't follow from the tables.** Codex has a=4 in every phase, so b=5 makes it 22 everywhere. It would tie claude in all five phases, not just 3 and 5. The "lower cost" tie-break rule is also first introduced here. *Verified.*
6. **Lines 40, 42, 98, 128: storage coverage contradicts itself.** Line 40 calls Realtime "the one piece" the local stack can't run. Line 42 and Risk 1 say Storage is missing too and that portfolio upload is tested in phase 4. Yet the phase 4 text (line 98) mentions only realtime chat.
7. **Lines 98, 130: "secret cards" is undefined.** Phase 4 can't run unattended because of this step, and the plan doesn't say who is asked, how, or for which secrets (Supabase token, Vercel token, Anthropic key).

### Nit

8. **Line 51 vs 105:** free's d is "fixed" at 4 but is 3 in phase 4, with no reason given.
9. **Line 112:** "usage claims" is ambiguous (traffic/user numbers, or how-to-use claims?), and a gate checks for exactly this term.
10. **Lines 56, 84, 133:** "gate" and "coverage gate" are used before risk 6 defines them. The plan doesn't say what the coverage gate measures.
11. **Lines 9, 37:** the plan never says what the "hand-written Supabase shim" emulates (`auth.uid()`, roles, JWT claims). That affects how much the DB tests can be trusted.
12. **Line 3 vs 44:** "Phases 1-4 of the previous plan" share numbers with this plan's phases 1-5.
13. **Lines 26, 30:** "portfolio" (who uploads it, and why) and "the role row" (which tables) are not explained.
14. **Lines 27, 135:** the AI cap is called "daily" in one place and "per-user" in another. State it once as a per-user daily cap with no global spend limit.
15. **Lines 9, 57:** the plan doesn't say how `npm run test:db` relates to `scripts/check-backend.sh`.
