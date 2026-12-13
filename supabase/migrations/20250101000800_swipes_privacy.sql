-- Mutual-swipe matching and PII column privacy.
-- Safe to re-run: IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS.

-- ============================================================
-- SWIPES
-- One row per (swiper, target) decision. Written only by record_swipe().
-- ============================================================

create table if not exists public.swipes (
  swiper_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null references public.profiles(id) on delete cascade,
  liked boolean not null,
  created_at timestamptz not null default now(),
  primary key (swiper_id, target_id),
  check (swiper_id <> target_id)
);

-- "Who liked me back?" lookup in record_swipe scans by target.
create index if not exists idx_swipes_target on public.swipes (target_id, swiper_id);

alter table public.swipes enable row level security;

-- Read-only for users, and only their own swipes: you can't see who liked you.
revoke all on table public.swipes from anon, authenticated;
grant select on table public.swipes to authenticated;
grant all on table public.swipes to service_role;

drop policy if exists "Users read own swipes" on public.swipes;
create policy "Users read own swipes"
  on public.swipes for select
  to authenticated
  using (swiper_id = (select auth.uid()));

-- ============================================================
-- MATCHES: cached AI explanation
-- ============================================================

alter table public.matches add column if not exists ai_explanation text;

-- Participants only ever change their own response (the guard_match_write
-- trigger checks which one). Without this, they could also write ai_explanation.
revoke update on table public.matches from authenticated;
grant update (candidate_response, referrer_response) on table public.matches to authenticated;

-- ============================================================
-- record_swipe
-- Called only by the server (service_role) after it has verified the session
-- and computed the score, so a client can't forge either.
-- ============================================================

create or replace function public.record_swipe(
  p_swiper uuid,
  p_target uuid,
  p_liked boolean,
  p_score numeric,
  p_breakdown jsonb
)
returns table (matched boolean, match_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_swiper_role text;
  v_target_role text;
  v_match_id uuid;
begin
  select role into v_swiper_role from profiles where id = p_swiper;
  select role into v_target_role from profiles where id = p_target;

  if v_swiper_role is null or v_target_role is null
     or not (
       (v_swiper_role = 'candidate' and v_target_role = 'referrer')
       or (v_swiper_role = 'referrer' and v_target_role = 'candidate')
     ) then
    raise exception 'swipes must be between a candidate and a referrer'
      using errcode = 'check_violation';
  end if;

  -- Serialize swipes on the same pair. Without it, two people liking each
  -- other at the same instant each miss the other's uncommitted swipe under
  -- READ COMMITTED, and neither creates the match.
  perform pg_advisory_xact_lock(
    hashtextextended(least(p_swiper, p_target)::text || greatest(p_swiper, p_target)::text, 0)
  );

  insert into swipes (swiper_id, target_id, liked)
  values (p_swiper, p_target, p_liked)
  on conflict (swiper_id, target_id)
  do update set liked = excluded.liked, created_at = now();

  if p_liked and exists (
    select 1 from swipes s
    where s.swiper_id = p_target and s.target_id = p_swiper and s.liked
  ) then
    -- status is derived by guard_match_write. The upsert also turns a legacy
    -- pending/declined row from the old request flow into an accepted match.
    insert into matches (candidate_id, referrer_id, candidate_response, referrer_response, score, breakdown)
    values (
      case when v_swiper_role = 'candidate' then p_swiper else p_target end,
      case when v_swiper_role = 'referrer' then p_swiper else p_target end,
      'accepted', 'accepted', p_score, coalesce(p_breakdown, '{}'::jsonb)
    )
    on conflict (candidate_id, referrer_id) do update
      set candidate_response = 'accepted',
          referrer_response = 'accepted',
          score = excluded.score,
          breakdown = excluded.breakdown
    returning id into v_match_id;

    return query select true, v_match_id;
  else
    return query select false, null::uuid;
  end if;
end;
$$;

revoke execute on function public.record_swipe(uuid, uuid, boolean, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.record_swipe(uuid, uuid, boolean, numeric, jsonb) to service_role;

-- ============================================================
-- PII: email and phone are readable only by their owner
-- RLS picks rows, not columns, so this uses column privileges instead.
-- ============================================================

revoke select on table public.profiles from anon, authenticated;
grant select (
  id, role, first_name, last_name, full_name, portfolio, previous_state,
  company, headline, bio, location, avatar_url, reputation_score,
  metadata, settings, created_at, updated_at
) on table public.profiles to authenticated;
-- insert/update stay granted to authenticated (Supabase default); the
-- own-profile RLS policies limit them to the caller's row.

create or replace function public.get_my_contact()
returns table (email text, phone text)
language sql
stable
security definer
set search_path = public
as $$
  select p.email, p.phone from public.profiles p where p.id = auth.uid();
$$;

revoke execute on function public.get_my_contact() from public, anon;
grant execute on function public.get_my_contact() to authenticated;
