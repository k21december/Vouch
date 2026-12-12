# Comprehension review of PLAN.md (Stage 6)

Reviewer: `egm-comprehension`, fresh context, given PLAN.md only. Split: FeatureRange 1..39, DetailedRange 40..101 (boundary at `## Phases`).

## FeatureRange (lines 1-39)

**What this proposes**
The current "candidate requests an intro, referrer accepts" flow gets replaced by Tinder-style mutual swiping. Candidates and referrers each see a deck of up to 20 profiles of the other role. A server action records each swipe and calls a Postgres function, `record_swipe`. In one transaction, that function stores the swipe and creates an accepted match when the like is mutual. The match then opens the existing realtime chat. On top of that, the plan adds:
- Column-level grants so email and phone are hidden from everyone except the owner.
- A server-only AI module that calls the Anthropic API to explain matches, suggest profile edits and suggest replies. It falls back to a template when there is no API key and is capped at 30 calls per user per day.
- A local test harness that runs the SQL and policies on a temporary Postgres 17 instance with a fake Supabase layer (the "shim").

**How the existing system works, per this document**
It is a Next.js 16 and Supabase app. It already has role onboarding (candidate or referrer), profiles for both roles, jobs, and a tested TypeScript match scorer. The server creates matches using Supabase's admin (service-role) key. Chat runs over Supabase Realtime and only opens once `matches.status = 'accepted'`. The document never says what Vouch is for. I inferred "job referrals connecting candidates with referrers" from the role names.

## DetailedRange (lines 40-101)

**What this proposes**
The work has four phases, run in order:
1. Import the code, add the swipe/match schema, PII privacy and the DB test harness.
2. Build the server-side deck and swipe actions.
3. Build the AI module.
4. Build the mobile UI, match modal, and the chat and AI wiring.

Each phase goes to one of four "engines" (claude, codex, free, lovable), picked by a weighted score: 2 × fit + cost + can-run-unattended + can-be-tested-here. Claude wins phases 1, 2 and 4, and "free" wins phase 3. I checked every row of the arithmetic and it is correct.

**How the existing system works, per this document**
This range adds a few facts. Two existing migrations (`0000_create_profiles.sql` and `0001_init.sql`) both create `profiles`. Some existing code reads `profiles` with `.select("*")`. This machine has no Docker or Supabase CLI. Lovable is a cloud builder that produces Vite React and syncs to GitHub.

## Findings

**1. Major: the "free" engine is never identified (lines 42-47, 71-80, 100).**
"claude", "codex" and "lovable" can be recognized as named tools. "free" is only described by its cost and rate limits. A reader can't tell what model or tool runs Phase 3, so they can't set it up or check the rubric scores given to it.

**2. Major: how phases are handed to engines is never explained (lines 40-47, 100).**
The doc never says that each phase is a task given to an AI coding agent, or who reviews and merges the result. Line 100 refers to "the prompt" being self-contained, but no prompts appear anywhere. The rubric shows up without any introduction of what an "engine" is.

**3. Major: no phase has a scope or done criteria (lines 49-91).**
Each phase is a heading, a score table and a rationale. What each phase delivers has to be pieced together from three places:
- The architecture table.
- Obligations buried in Risks: Phase 1 must grep and fix every `select *` caller, Phase 2's tests must cover profile reads, and Phase 3 must add a no-PII prompt test.
- Unexplained counts, such as "eight overlapping migrations" in Phase 1, which are never listed and never marked as new or existing.

The doc also doesn't say whether Phase 4's "AI wiring" must wait for Phase 3, which line 100 warns may stall.

**4. Major: Vouch's purpose and the role of jobs are never stated (lines 1-3, 30).**
The doc never says what the product does. The existing system has "jobs", but the new flow is profile-to-profile swiping. It doesn't say whether matches or scores still involve jobs, or whether jobs drop out of the matching flow.

**5. Major: where `score` goes is unclear (lines 14, 28, 29).**
`record_swipe` takes a `score`, and line 29 says the design keeps the client from forging it. But the `swipes` columns don't include a score, and the doc never says which `matches` column stores it or what reads it later. Someone implementing `record_swipe` can't tell where the value goes.

**6. Nit: match status is described two ways (lines 15, 38).**
Line 15 says "insert match (status accepted)". Line 38 says "both responses `accepted`", which suggests per-side response columns on `matches` that are never described. The doc also doesn't say what happens to existing pending or requested matches when the old flow is removed.

**7. Nit: "(interview answer)" is unexplained (line 25).**
The table column header implies the plan is prepared for an interview. Nothing says so.

**8. Nit: Krishaan is never introduced (lines 42, 96).**
Krishaan is presumably the project owner and whoever pays for the engines, but the doc never says so.

**9. Nit: the "barred" rule is never stated (lines 56, 67, 78).**
Lovable is "barred" from non-front-end phases. The rule that Lovable may only do front-end work is only implied.

**10. Nit: the Phase 2 rationale is hard to follow (line 69).**
"One point of fit beats the cheaper engine by one" only makes sense once you remember that fit counts double: claude is +2 on fit and −2 on cost, which still leaves it ahead by one. Saying that directly would help.

**11. Nit: several smaller gaps.**
- "AI chips" (line 19) is never defined.
- "Visible profiles" (line 30) implies a visibility flag that isn't described.
- How the 200-profile pool is chosen or ordered isn't stated.
- The doc says re-swipes are idempotent but not whether a "no" can later become a "yes".
- What the user sees when the 30-call daily AI cap is hit isn't stated.
- Which columns count as "non-PII" is never listed; only email and phone are named as PII.

**12. Nit: chat RLS is worded two ways (lines 18, 33).**
The diagram says "participant of accepted match". The table says "sender must be a participant", which covers writes only. The test description on line 33 covers both reading and writing.

**Verdict:** A reader can follow what is being built. How the work is split is only partly self-contained: one of the executors ("free") is never identified, and the phases have no scope of their own.

The reviewer read only PLAN.md and its persona file. It did not check the plan's claims against the source repo.
