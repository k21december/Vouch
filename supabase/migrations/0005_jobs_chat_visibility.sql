-- Jobs, user-created matches, chat, and the row visibility the product needs.
-- Safe to re-run: new objects use IF NOT EXISTS / DROP POLICY IF EXISTS.
-- Does not print secrets. Apply on the Supabase project; this file does not
-- connect to production by itself.

-- ============================================================
-- JOBS
-- ============================================================

create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  company text not null,
  description text not null,
  location text,
  salary_range text,
  requirements text[],
  job_url text,
  created_at timestamptz not null default now()
);

alter table public.jobs add column if not exists location text;
alter table public.jobs add column if not exists salary_range text;
alter table public.jobs add column if not exists requirements text[];
alter table public.jobs add column if not exists job_url text;
alter table public.jobs add column if not exists created_at timestamptz not null default now();

create index if not exists idx_jobs_referrer on public.jobs (referrer_id);

alter table public.jobs enable row level security;

revoke all on table public.jobs from anon;
grant select, insert, update, delete on table public.jobs to authenticated;
grant all on table public.jobs to service_role;

-- ============================================================
-- MATCH RESPONSES
-- ============================================================

alter table public.matches
  add column if not exists candidate_response text not null default 'pending';

alter table public.matches
  add column if not exists referrer_response text not null default 'pending';

alter table public.matches
  add column if not exists status text not null default 'pending';

alter table public.matches
  add column if not exists job_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'matches_candidate_response_check'
  ) then
    alter table public.matches
      add constraint matches_candidate_response_check
      check (candidate_response in ('pending', 'accepted', 'declined'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'matches_referrer_response_check'
  ) then
    alter table public.matches
      add constraint matches_referrer_response_check
      check (referrer_response in ('pending', 'accepted', 'declined'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'matches_status_check'
  ) then
    alter table public.matches
      add constraint matches_status_check
      check (status in ('pending', 'accepted', 'declined'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'matches_job_id_fkey'
  ) then
    alter table public.matches
      add constraint matches_job_id_fkey
      foreign key (job_id) references public.jobs(id) on delete set null;
  end if;

  -- Direct FKs so PostgREST can embed candidate and referrer profiles from matches.
  -- NOT VALID so a historical row missing a profile row does not abort this migration.
  if not exists (
    select 1 from pg_constraint where conname = 'matches_candidate_profile_fkey'
  ) then
    alter table public.matches
      add constraint matches_candidate_profile_fkey
      foreign key (candidate_id) references public.candidate_profiles(user_id)
      on delete cascade
      not valid;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'matches_referrer_profile_fkey'
  ) then
    alter table public.matches
      add constraint matches_referrer_profile_fkey
      foreign key (referrer_id) references public.referrer_profiles(user_id)
      on delete cascade
      not valid;
  end if;
end $$;

create index if not exists idx_matches_job on public.matches (job_id);
create index if not exists idx_matches_status on public.matches (status);

grant select, update on table public.matches to authenticated;
grant all on table public.matches to service_role;

-- ============================================================
-- CHAT
-- ============================================================

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 4000),
  created_at timestamptz not null default now()
);

-- Older drafts of this table (schema.sql) keyed messages by request_id.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'chat_messages' and column_name = 'request_id'
  ) then
    alter table public.chat_messages alter column request_id drop not null;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'chat_messages' and column_name = 'match_id'
  ) then
    alter table public.chat_messages
      add column match_id uuid references public.matches(id) on delete cascade;
  end if;
end $$;

create index if not exists idx_chat_messages_match_created
  on public.chat_messages (match_id, created_at);

alter table public.chat_messages enable row level security;

revoke all on table public.chat_messages from anon;
grant select, insert on table public.chat_messages to authenticated;
grant all on table public.chat_messages to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'chat_messages'
     ) then
    alter publication supabase_realtime add table public.chat_messages;
  end if;
end $$;

-- ============================================================
-- HELPERS
-- Role lookup must bypass RLS. Selecting profiles from a profiles
-- policy recurses and fails the query.
-- ============================================================

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create or replace function private.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

revoke all on function private.current_user_role() from public, anon;
grant execute on function private.current_user_role() to authenticated, service_role;

create or replace function public.derive_match_status(
  candidate_response text,
  referrer_response text
)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when candidate_response = 'declined' or referrer_response = 'declined' then 'declined'
    when candidate_response = 'accepted' and referrer_response = 'accepted' then 'accepted'
    else 'pending'
  end;
$$;

revoke all on function public.derive_match_status(text, text) from public, anon, authenticated;

create or replace function public.prevent_profile_role_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and old.role is not null
     and new.role is distinct from old.role then
    raise exception 'profile role cannot be changed';
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_role_immutable on public.profiles;
create trigger profiles_role_immutable
  before update on public.profiles
  for each row
  execute function public.prevent_profile_role_change();

revoke all on function public.prevent_profile_role_change() from public, anon, authenticated;

create or replace function public.guard_match_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  own_old text;
  own_new text;
begin
  if tg_op = 'INSERT' then
    new.candidate_response := coalesce(new.candidate_response, 'pending');
    new.referrer_response := coalesce(new.referrer_response, 'pending');
    new.status := public.derive_match_status(new.candidate_response, new.referrer_response);
    return new;
  end if;

  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    new.status := public.derive_match_status(new.candidate_response, new.referrer_response);
    return new;
  end if;

  if new.id is distinct from old.id
     or new.candidate_id is distinct from old.candidate_id
     or new.referrer_id is distinct from old.referrer_id
     or new.score is distinct from old.score
     or new.breakdown is distinct from old.breakdown
     or new.job_id is distinct from old.job_id
     or new.created_at is distinct from old.created_at then
    raise exception 'only your response can be changed';
  end if;

  if actor = old.candidate_id then
    own_old := old.candidate_response;
    own_new := new.candidate_response;
    if new.referrer_response is distinct from old.referrer_response then
      raise exception 'only your response can be changed';
    end if;
  elsif actor = old.referrer_id then
    own_old := old.referrer_response;
    own_new := new.referrer_response;
    if new.candidate_response is distinct from old.candidate_response then
      raise exception 'only your response can be changed';
    end if;
  else
    raise exception 'not a participant';
  end if;

  if own_new is distinct from own_old then
    if own_old = 'declined' then
      raise exception 'response already recorded';
    elsif own_old = 'accepted' and own_new is distinct from 'declined' then
      raise exception 'invalid response';
    elsif own_old = 'pending' and own_new not in ('accepted', 'declined') then
      raise exception 'invalid response';
    end if;
  end if;

  new.status := public.derive_match_status(new.candidate_response, new.referrer_response);
  return new;
end;
$$;

drop trigger if exists matches_guard_write on public.matches;
create trigger matches_guard_write
  before insert or update on public.matches
  for each row
  execute function public.guard_match_write();

revoke all on function public.guard_match_write() from public, anon, authenticated;

-- Callers of the match trigger need to execute this pure helper.
grant execute on function public.derive_match_status(text, text) to authenticated, service_role;

-- ============================================================
-- PROFILE VISIBILITY
-- ============================================================

drop policy if exists "Users can read own profile" on public.profiles;
drop policy if exists "Users can insert own profile" on public.profiles;
drop policy if exists "Users can update own profile" on public.profiles;
drop policy if exists "Candidates can read visible referrer profiles" on public.profiles;
drop policy if exists "Match participants can read counterpart profiles" on public.profiles;

create policy "Users can read own profile"
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()));

create policy "Users can insert own profile"
  on public.profiles for insert
  to authenticated
  with check (id = (select auth.uid()));

create policy "Users can update own profile"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "Candidates can read visible referrer profiles"
  on public.profiles for select
  to authenticated
  using (
    role = 'referrer'
    and coalesce((settings ->> 'profile_visible')::boolean, true)
    and private.current_user_role() = 'candidate'
  );

create policy "Match participants can read counterpart profiles"
  on public.profiles for select
  to authenticated
  using (
    exists (
      select 1 from public.matches m
      where (
        m.candidate_id = profiles.id
        and m.referrer_id = (select auth.uid())
      ) or (
        m.referrer_id = profiles.id
        and m.candidate_id = (select auth.uid())
      )
    )
  );

drop policy if exists "Referrers can view matched candidate profiles" on public.candidate_profiles;
create policy "Referrers can view matched candidate profiles"
  on public.candidate_profiles for select
  to authenticated
  using (
    exists (
      select 1 from public.matches m
      where m.candidate_id = candidate_profiles.user_id
        and m.referrer_id = (select auth.uid())
    )
  );

drop policy if exists "Candidates can read referrer profiles" on public.referrer_profiles;
create policy "Candidates can read referrer profiles"
  on public.referrer_profiles for select
  to authenticated
  using (private.current_user_role() = 'candidate');

-- ============================================================
-- MATCH UPDATE + JOBS + CHAT POLICIES
-- ============================================================

drop policy if exists "Participants update own response" on public.matches;
create policy "Participants update own response"
  on public.matches for update
  to authenticated
  using (
    candidate_id = (select auth.uid())
    or referrer_id = (select auth.uid())
  )
  with check (
    candidate_id = (select auth.uid())
    or referrer_id = (select auth.uid())
  );

drop policy if exists "Authenticated users read jobs" on public.jobs;
drop policy if exists "Referrers insert own jobs" on public.jobs;
drop policy if exists "Referrers update own jobs" on public.jobs;
drop policy if exists "Referrers delete own jobs" on public.jobs;

create policy "Authenticated users read jobs"
  on public.jobs for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = jobs.referrer_id
        and (
          p.id = (select auth.uid())
          or coalesce((p.settings ->> 'profile_visible')::boolean, true)
        )
    )
  );

create policy "Referrers insert own jobs"
  on public.jobs for insert
  to authenticated
  with check (
    referrer_id = (select auth.uid())
    and private.current_user_role() = 'referrer'
  );

create policy "Referrers update own jobs"
  on public.jobs for update
  to authenticated
  using (referrer_id = (select auth.uid()))
  with check (referrer_id = (select auth.uid()));

create policy "Referrers delete own jobs"
  on public.jobs for delete
  to authenticated
  using (referrer_id = (select auth.uid()));

drop policy if exists "Participants read accepted match chat" on public.chat_messages;
drop policy if exists "Participants send accepted match chat" on public.chat_messages;

create policy "Participants read accepted match chat"
  on public.chat_messages for select
  to authenticated
  using (
    exists (
      select 1 from public.matches m
      where m.id = chat_messages.match_id
        and m.status = 'accepted'
        and (
          m.candidate_id = (select auth.uid())
          or m.referrer_id = (select auth.uid())
        )
    )
  );

create policy "Participants send accepted match chat"
  on public.chat_messages for insert
  to authenticated
  with check (
    sender_id = (select auth.uid())
    and exists (
      select 1 from public.matches m
      where m.id = chat_messages.match_id
        and m.status = 'accepted'
        and (
          m.candidate_id = (select auth.uid())
          or m.referrer_id = (select auth.uid())
        )
    )
  );

-- ============================================================
-- PORTFOLIO FILES FOR MATCHED REFERRERS
-- ============================================================

drop policy if exists "Candidates update own portfolio" on storage.objects;
create policy "Candidates update own portfolio"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'portfolios'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'portfolios'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Matched referrers read candidate portfolios" on storage.objects;
create policy "Matched referrers read candidate portfolios"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'portfolios'
    and exists (
      select 1 from public.matches m
      where m.referrer_id = (select auth.uid())
        and (storage.foldername(name))[1] = m.candidate_id::text
    )
  );

-- ============================================================
-- BACKFILL RESPONSES FROM EXISTING REFERRER DECISIONS
-- ============================================================

update public.matches m
set referrer_response = case d.decision
  when 'accept' then 'accepted'
  else 'declined'
end
from public.decisions d
where d.match_id = m.id
  and m.referrer_response = 'pending';
