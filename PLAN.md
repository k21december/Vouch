# Vouch: finish, test and deploy (plan v2, 2026-12-13)

Vouch is a job-referral marketplace. Candidates and referrers swipe on each other, and a mutual like creates a match. Matched pairs can then chat. Phases 1-4 of the previous plan (called P1-P4 below to keep them apart from this plan's phases; see git history of this file and BUILDLOG.md) already built the swipe schema, PII column grants, the race-safe `record_swipe`, the AI module, the swipe UI and chat. This plan covers what's left: an audit, closing the backend gaps, auth flows, end-to-end tests with CI, deployment and an honest README.

## What exists today (checked 2026-12-13)

- Next.js 16 App Router, React 19, Tailwind 4, `@supabase/ssr`, zod 4. Server actions in 8 files (onboarding, both profile forms, post-job, chat, AI, discovery, admin seed).
- 9 SQL migrations. Their names won't work with the Supabase CLI: `0000b_…` isn't a valid version, and two files share version `0001`. Nothing has been pushed to a real Supabase project yet, so renaming them is safe.
- `npm run test:db`: a throwaway Postgres 17 (binaries in `.tools/pg17`) plus a hand-written Supabase shim (`tests/db/00_supabase_shim.sql`: the `anon`/`authenticated`/`service_role` roles, an `auth.users` table and `auth.uid()` read from the `request.jwt.claims` setting, so tests switch users with `set role` + a claims GUC). Tests cover privacy, swipes, the two-session swipe race, chat and the deck queries.
- `npm test`: 40 node:test unit tests. CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests and build. It doesn't run DB tests.
- Auth: login and signup pages exist. There's no password reset, no `/auth/confirm` route for email links, and logout is a GET route.
- No Playwright and no git remote. Nobody has run the app against a real Supabase project.
- Machine: Node 24, Playwright Chromium in `~/.cache/ms-playwright`, `gh` authenticated as k21december, repo-local git identity already set (Krishaan). **The Docker socket is permission-denied and there's no sudo**, so `supabase start` isn't an option here.

## Architecture (target state after phase 5)

Items marked † don't exist yet and are built by the phase in brackets. Everything else exists today.

```
Browser (React 19, mobile-first)
  |  server actions (zod-validated)        Realtime websocket (chat_messages INSERT, RLS-filtered)
  v                                                   ^
Next.js 16 on Vercel  --@supabase/ssr, user JWT-->  Supabase
  - middleware: session refresh, auth + role gate     - Auth (GoTrue): email/password, confirm, recovery
  - /auth/confirm†[2]: verifyOtp(token_hash)            - Postgres + RLS + column grants (email/phone hidden)
  - server actions: onboarding, profiles, swipe,      - record_swipe(): per-pair advisory lock -> match
    sendMessage†[1], AI, post-job                     - Realtime publication†[1]: chat_messages
  - service-role client only in seed + AI cache write - Storage: private portfolio bucket
  - Anthropic API (server only, cached + daily cap)
```

Data flow for the core journey once phases 1-2 land: sign up, confirm the email through `/auth/confirm`, fill in onboarding (a server action that upserts `profiles` plus the role row, `candidates` or `referrers`), then the deck loads. The deck is read with the user's own session, so RLS decides who is visible. A swipe calls the `swipe()` action, which calls `record_swipe()`. That function takes `pg_advisory_xact_lock` on the pair, so two people liking each other at the same moment still produce exactly one match. On a mutual like the match modal opens and fetches the AI explanation (cached on the match row; the AI cap is 30 calls per user per UTC day, with no global spend cap). Candidates can upload a portfolio file to the private Storage bucket and read it back through a short-lived signed URL from `/api/portfolio/signed-url`. Storage policies today allow only the owner to read it; whether matched referrers should see it is a gap for the phase 1 audit to decide. Chat sends go through `sendMessage` (zod, plus a DB CHECK on length), and inserts reach the other side through Realtime `postgres_changes`, which RLS filters.

### Test layers (target; today only the first two exist)

| Layer | Runs where | What it proves |
|---|---|---|
| `npm test` (node:test) | anywhere | pure logic: zod schemas, deck rules, gesture math, AI decisions, safe `next` redirects |
| `npm run test:db` | local Postgres 17 + shim | every table's RLS for anon, outsider, participant and owner; the swipe race; that `chat_messages` is in the realtime publication (phase 1 adds both the publication migration and this test) |
| auth integration†[2] | local stack (below) | signup, email confirm, login, reset, through real GoTrue and Mailpit |
| Playwright†[3] | local stack + `next start` | the main user journeys in two browser contexts at 390×844 |
| live smoke†[4] | deployed URL | a subset of the journeys plus the two things the local stack can't run: **realtime chat delivery** and **portfolio upload/signed-URL read (Storage)** |

**Local stack without Docker.** Phase 2 runs the real Supabase components as plain binaries: Postgres 17 (already in `.tools`), PostgREST, Supabase Auth (GoTrue) and Mailpit, behind a ~60-line Node proxy on :54321 that maps `/auth/v1` and `/rest/v1` the way Kong does. The same script runs in CI, so local and CI behave the same. The Realtime server (Elixir) and the Storage server aren't run locally. Realtime delivery and portfolio upload are tested only against the live deployment in phase 4 (step 4 of its prompt). In an interview this is the honest trade-off: the local stack gives hermetic, fast E2E on a machine with no Docker, and the two missing services get covered by the live smoke test.

## Phases and engine choice

An **engine** is the coding agent the runner launches for one phase: it gets the phase prompt from `plan.json`, works unattended in this repo, and the runner then executes the phase's `check` script. A **run** is one such launch; **turn limit** is the runner's cap on agent turns per run. The four engines:
- **claude**: Claude Code CLI, billed to Krishaan's Claude plan ("plan credit").
- **codex**: OpenAI Codex CLI, billed to Krishaan's OpenAI plan.
- **free**: the runner's no-cost engine (a free-tier model behind the same CLI harness).
- **lovable**: Lovable's hosted app builder. The runner's own policy restricts it to web front-end work.

Rubric: (a) capability fit, (b) cost to Krishaan, (c) runs unattended here, (d) output testable here. Each is 1-5 and **higher is always better**, so b=5 means cheapest (free) and b=1 most expensive. Anchors: 5 = no doubt, 3 = workable with known caveats, 1 = effectively ruled out. Total = 2a + b + c + d (max 25). **Tie-break:** on equal totals, the lower-cost engine (higher b) wins.

Fixed scores across phases:
- **claude**: b=2 (plan credit; past phases cost $0.75-5.38, typically ~$2), c=5 (17 of 20 past runs finished; the misses were turn limits), d=5.
- **codex**: b=3 (cost depends on an OpenAI plan that's unclear), c=4 (unattended CLI, but no track record on this machine), d=5.
- **free**: b=5, c=1 (4 of 4 past runs errored with `UnknownError` before producing code), d=4 except phase 4, where d=3 because deploy output can only be checked against live services this engine can't be given secrets for.
- **lovable**: b=3 (1,000 credits), c=2 (hosted builder, not driven from this shell), d=1 (output lives in Lovable, not in this repo's test harness). It's only allowed for web front ends, and every phase here is backend, test, infra or docs work, so a ≤2 everywhere.

### Phase 1: Audit, migrations in CLI format, validation, RLS coverage, realtime publication

Builds `AUDIT.md` (feature × works end-to-end? × evidence × gap × fixing phase). Renames migrations to `YYYYMMDDHHMMSS_name.sql` and adds `supabase/config.toml`. Puts zod schemas behind every server action, adds a `sendMessage` action plus a DB length CHECK, and makes the AI cache write conditional so two concurrent writers can't overwrite each other. Adds the realtime publication migration, an RLS test for every table and a coverage gate (`scripts/check-rls-coverage.sh`: fails if any public table has RLS off or isn't named in any `tests/db` file), and makes the seed idempotent.
Check: `bash scripts/check-backend.sh`, which runs lint, typecheck, `npm test`, `npm run test:db`, the migration-name and RLS-coverage gates with their self-tests, and the build. A **gate** throughout this plan is a check script that exits nonzero on failure.

| Engine | a | b | c | d | Total |
|---|---|---|---|---|---|
| claude | 5 | 2 | 5 | 5 | **22** |
| codex | 4 | 3 | 4 | 5 | 20 |
| free | 2 | 5 | 1 | 4 | 14 |
| lovable | 1 | 3 | 2 | 1 | 8 |

**Choice: claude.** The work is multi-file RLS and SQL reasoning with concurrency, which is exactly where capability decides the outcome.

### Phase 2: Docker-free local Supabase stack and auth flows

Builds `scripts/local-stack.sh` (pinned PostgREST, GoTrue and Mailpit binaries, a Node gateway, generated JWT keys in a gitignored `.env.e2e`). Adds `/auth/confirm` (`verifyOtp`), forgot and reset password pages, POST logout and a safe `next` redirect. An integration test drives signup → confirm → login → reset through Mailpit.
Check: `bash scripts/check-auth.sh`.

| Engine | a | b | c | d | Total |
|---|---|---|---|---|---|
| claude | 5 | 2 | 5 | 5 | **22** |
| codex | 4 | 3 | 4 | 5 | 20 |
| free | 2 | 5 | 1 | 4 | 14 |
| lovable | 1 | 3 | 2 | 1 | 8 |

**Choice: claude.** Wiring GoTrue's own migrations, Supabase roles and a Kong-like gateway by hand takes long debugging sessions. The free engine is weakest there and has never finished a run.

### Phase 3: Playwright journeys, phone layout gate and CI

Covers 8 journeys, one spec file each, using two browser contexts for matching and chat:
1. Candidate signup → confirm link from Mailpit → onboarding → deck shows a seeded referrer.
2. Referrer signup → onboarding → profile edit: invalid input shows the zod error, valid input survives a reload.
3. Mutual match across two contexts: match modal with both names and the fallback AI text, the match in both Matches lists, the same person not offered again.
4. Chat: sender sees the message, the other user sees it after reload (no-reload delivery is tagged `@live`), empty and 2001-char messages rejected.
5. Password reset via `/forgot-password` → Mailpit → `/reset-password` → login; an unknown email gets the same message.
6. Privacy: no network response seen by A contains B's email or phone.
7. Auth gates: logged-out redirects to `/login?next=…`, wrong role redirected away, POST logout ends the session.
8. Layout: every main page per role at 390×844 with no horizontal scroll and no broken images, with a screenshot saved.

Done when all 8 pass twice in a row on the mobile and desktop projects. CI gets a `db` job and an `e2e` job on the same stack script, and the workflow is validated with `actionlint`. A self-test proves the gate fails on a failing spec.
Check: `bash scripts/check-e2e.sh`.

| Engine | a | b | c | d | Total |
|---|---|---|---|---|---|
| claude | 5 | 2 | 5 | 5 | **22** |
| codex | 4 | 3 | 4 | 5 | 20 |
| free | 3 | 5 | 1 | 4 | 16 |
| lovable | 1 | 3 | 2 | 1 | 8 |

**Choice: claude.** Multi-context flake hunting across Next, GoTrue and Postgres rewards long reasoning. Codex is the runner-up if plan credit runs short.

### Phase 4: Deploy to Supabase and Vercel, then smoke-test the live URL

Starts by asking Krishaan for secrets through **secret cards**: the runner's prompt for one secret value at a time, entered by Krishaan and never shown in chat or logs. One card each for `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`, the anon key, the service-role key, `VERCEL_TOKEN` (plus team scope if any), and an optional `ANTHROPIC_API_KEY`. The phase stops there until they're provided. Runs `supabase link`, `db push` and `config push` (auth URLs, email templates), then a live RLS probe with the anon key. Sets Vercel env vars, runs `vercel deploy --prod`, seeds demo accounts and runs the Playwright `live` project: realtime chat across two contexts without reload, a candidate portfolio upload read back by its owner through a signed URL (and refused for any other user), the generic reset message, and the phone-layout and privacy checks.
Check: `bash scripts/check-live.sh`.

| Engine | a | b | c | d | Total |
|---|---|---|---|---|---|
| claude | 5 | 2 | 5 | 5 | **22** |
| codex | 4 | 3 | 4 | 5 | 20 |
| free | 2 | 5 | 1 | 3 | 13 |
| lovable | 1 | 3 | 2 | 1 | 8 |

**Choice: claude.** The phase handles production credentials and needs judgment about irreversible steps (`db push`), so the most capable engine with a reliable finishing record goes here.

### Phase 5: README with architecture, decisions and a verified test inventory

Rewrites the README: a mermaid architecture diagram, a decision table (choice, why, alternative rejected) for interview prep, and test counts generated from real runs. It also lists what isn't tested and the live URL with the date of the last smoke test. A gate rejects stale counts, dead paths and usage claims, meaning adoption or traffic claims ("used by", "500 users", "trusted by", "production-ready") that no data backs.
Check: `bash scripts/check-readme.sh`.

| Engine | a | b | c | d | Total |
|---|---|---|---|---|---|
| claude | 5 | 2 | 5 | 5 | **22** |
| codex | 4 | 3 | 4 | 5 | 20 |
| free | 3 | 5 | 1 | 4 | 16 |
| lovable | 1 | 3 | 2 | 1 | 8 |

**Choice: claude.** The README has to explain design choices accurately across the whole codebase. On paper the free engine fits a docs phase, but its 0-for-4 record makes it unlikely to finish unattended.

No phase is tied. Claude wins every phase by 2 points over codex, and in each case the margin comes from capability (a, weighted ×2) and the known track record (c). Codex has a=4, c=4, d=5 in every phase, so if its cost turns out to be $0 on Krishaan's plan, b rises to 5 and it ties claude at 22 in **all five** phases. The tie-break would then pick codex everywhere. That's worth checking before running; if it happens, keep claude at least for phases 2 and 4, where the c score (no track record vs. 17 of 20 finished) is the real risk, by re-scoring c honestly rather than leaning on the tie-break.

## Risks

1. **Local stack fidelity.** GoTrue + PostgREST without Kong or Realtime isn't real Supabase. Mitigation: pinned versions that match hosted Supabase where possible, the same script in CI, and realtime and storage covered by the phase 4 live smoke test. If GoTrue has no prebuilt Linux binary, phase 2 builds it with Go (install the Go tarball to `~/tools`) instead of skipping it.
2. **Migration rename.** Renaming is safe only because nothing has been pushed yet. Phase 4 must run `db push --dry-run` and show the list before the real push. Once pushed, migrations are append-only.
3. **Secrets.** Phase 4 can't finish unattended: it stops for secret cards. Secrets go only in gitignored `.env.deploy.local` (mode 600), checked with `git check-ignore` before writing. If Krishaan doesn't provide them, the phase reports exactly what's missing and its check fails honestly.
4. **CI never runs on GitHub until a remote exists.** There's no remote. Phase 3 validates the workflow with actionlint and runs the same scripts locally. Phase 4 asks Krishaan before creating a GitHub repo or pushing anything.
5. **Email on live.** Supabase's built-in SMTP is rate-limited (a few emails per hour). The live smoke test uses pre-seeded, pre-confirmed demo accounts and checks only that the reset request returns the generic message. It doesn't read real inboxes.
6. **Self-written gates.** Each phase writes its own check script, which could end up too weak. Every gate needs a self-test that feeds it a broken input and confirms it fails, and each later gate calls the earlier ones so regressions show up.
7. **Cost.** At historical rates the five claude phases come to roughly $10-20 of plan credit. Phase 3 is the most likely to hit a turn limit. If it does, rerun it: the check is resumable because it only tests the end state.
8. **Things to watch:** Next 16 deprecates `middleware.ts` in favour of `proxy.ts` (it works for now, so leave it); Supabase email links use PKCE/token_hash, so the hosted email templates must point at `/auth/confirm`; the AI cap is per user per UTC day (30 calls), not a global spend cap.
