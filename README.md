# Vouch

Vouch connects job candidates with people who can refer them. A candidate requests an intro to a referrer or one of their jobs. Both people accept or decline. When both accept, they can chat.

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

**Fixes to existing migrations.** A fresh database could not apply them in order. Two small changes, neither of which changes anything for a database that already ran them:

- `0001_init.sql` ran `create extension vector` unconditionally. Nothing uses pgvector, and plain Postgres doesn't ship it, so it now runs only when the extension is available.
- `0001_init.sql` created the policy "Referrers can view matched candidate profiles" (which reads `matches`) above the `create table matches`. It was moved below. `0005` drops and recreates the same policy anyway.

The duplicate `profiles` creation in `0000_create_profiles.sql` and `0001_init.sql` was not a problem: both use `create table if not exists`, so `0000`'s version (nullable `role`, plus `full_name`, `phone`, `portfolio`, `previous_state`, `updated_at`) is the one that exists.

## Stack

- Next.js (App Router), React, TypeScript, Tailwind
- Supabase Auth, Postgres, Storage, and Realtime
- Vercel can host the app. This repo does not deploy or change a live project on its own.

## How a match works

1. A person signs up and picks candidate or referrer during onboarding. The role is stored on `profiles` and a database trigger rejects later changes from the browser.
2. The candidate completes `candidate_profiles`. The referrer completes `referrer_profiles` and can post a row in `jobs`.
3. The candidate requests an intro. A server action checks the signed-in user, scores the pair with `computeScore` in `src/lib/matching/score.ts`, and inserts a `matches` row with the service role. The candidate’s response is `accepted`. The referrer’s response starts as `pending`.
4. Seeded matches, if you run the seed, start `pending` on both sides.
5. Each person can accept or decline their own response. Chat (`chat_messages`) opens only when `matches.status` is `accepted`, which is both responses accepted. Realtime delivers new messages when the table is in the `supabase_realtime` publication.

Referrers can read a matched candidate’s name, candidate profile, and portfolio file. Candidates can read referrers who leave profile visibility on, and either party can read the other profile once a match exists.

## Project layout

- `src/app` — routes. Signed-out `/` is the landing page. Signed-in people go to `/candidate` or `/referrer`.
- `src/lib/matching` — score, match creation, and accept/decline.
- `src/lib/supabase` — browser, server, and service-role clients.
- `supabase/migrations` — schema. `0001_vouch_mvp.sql` is an empty placeholder so it no longer fights `0001_init.sql`. New product tables and policies are in `0005_jobs_chat_visibility.sql`.

## Local setup

1. Create a Supabase project (or use the local CLI). Do not point this app at a production project unless you mean to.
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

5. Open `/signup`, create a candidate and a referrer (two browsers or a private window), finish onboarding, post a job as the referrer, then request an intro as the candidate.

`npm test` covers the scorer and the match-status rules. `npm run lint`, `npm run typecheck`, and `npm run build` are the same checks as CI.

### Environment variables

| Name | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Browser and server | API URL, `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser and server | Public anon key |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Server only, optional | Runtime fallback if the public variables were not present at build time |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | Creates matches and demo users. Never expose it as `NEXT_PUBLIC_` |
| `SEED_SECRET` | Server only | Required header `x-seed-secret` for `POST /api/seed` |
| `DEMO_USER_PASSWORD` | Server only | Password for demo accounts. At least 8 characters. Not stored in git |
| `DEV_ADMIN_EMAILS` | Server only | Comma-separated emails allowed to open `/admin/seed` while signed in |

Next.js inlines `NEXT_PUBLIC_*` when it builds. Changing those in a host does not affect an already built deployment until you build again.

If email confirmation is enabled in Supabase Auth, signup stays on the page and asks the person to confirm before onboarding. If confirmation is off, signup continues straight through.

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
6. Apply `supabase/migrations`, including `0005_jobs_chat_visibility.sql`, on that project. Until `jobs`, match response columns, chat, and the new policies exist, discover, intros, names, portfolios, and chat will fail even if health is ok.
7. Set `SUPABASE_SERVICE_ROLE_KEY` on the server. Without it, health can still be ok, but requesting an intro returns an error because match rows are inserted with the service role so a browser cannot forge the score.
8. Set `SEED_SECRET` before using `POST /api/seed`, and `DEMO_USER_PASSWORD` before seeding. The route no longer trusts an `x-admin-email` header.

## Known gaps

- Email and phone live on `profiles`. Matched people, and candidates browsing visible referrers, can read those columns. Hiding them needs a narrower view or function; row policies cannot hide single columns.
- The score uses skills, domains, seniority, impact, and intent role. The job posting is stored on the match and is not a separate score input.
- A candidate has one match per referrer, not one per job.
- Chat realtime depends on the migration adding `chat_messages` to `supabase_realtime`. If that publication is missing, messages still save and show on reload.
- This workspace was not pointed at the live Supabase project, and the live site was not modified.
