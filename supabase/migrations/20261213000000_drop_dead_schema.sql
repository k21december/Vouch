-- Remove schema left over from the old request/accept flow that nothing reads
-- or writes any more. Matches are created only by record_swipe() (service
-- role), already accepted, so users never update a match.

-- decisions: the referrer accept/decline table. No code reads or writes it.
drop table if exists public.decisions;

-- Per-side responses + the trigger that derived status from them. record_swipe
-- now writes status directly; status stays because chat and match lists key on it.
drop policy if exists "Participants update own response" on public.matches;
revoke insert, update, delete on table public.matches from anon, authenticated;
drop trigger if exists matches_guard_write on public.matches;
drop function if exists public.guard_match_write();
drop function if exists public.derive_match_status(text, text);
alter table public.matches drop column if exists candidate_response;
alter table public.matches drop column if exists referrer_response;

-- Profile columns from the first template that nothing displays or writes.
alter table public.profiles drop column if exists reputation_score;
alter table public.profiles drop column if exists metadata;

-- Events are written only by the server (logEvent uses the service role). A
-- user-side insert policy only let people spam their own event log.
drop policy if exists "Users can insert own events" on public.events;
revoke insert, update, delete on table public.events from anon, authenticated;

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

  -- Also rejects swiping on yourself: you can't be both roles.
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
    -- A repeat like (or an old pending row) lands on the same pair row.
    insert into matches (candidate_id, referrer_id, status, score, breakdown)
    values (
      case when v_swiper_role = 'candidate' then p_swiper else p_target end,
      case when v_swiper_role = 'referrer' then p_swiper else p_target end,
      'accepted', p_score, coalesce(p_breakdown, '{}'::jsonb)
    )
    on conflict (candidate_id, referrer_id) do update
      set status = 'accepted',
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

-- Candidates could read every referrer_profiles row, including referrers who
-- turned visibility off. Match the profiles rule: visible, or already matched.
create or replace function private.is_visible_referrer(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_user
      and p.role = 'referrer'
      and coalesce((p.settings ->> 'profile_visible')::boolean, true)
  );
$$;

revoke all on function private.is_visible_referrer(uuid) from public, anon;
grant execute on function private.is_visible_referrer(uuid) to authenticated, service_role;

drop policy if exists "Candidates can read referrer profiles" on public.referrer_profiles;
create policy "Candidates can read referrer profiles"
  on public.referrer_profiles for select
  to authenticated
  using (
    private.current_user_role() = 'candidate'
    and (
      private.is_visible_referrer(user_id)
      or exists (
        select 1 from public.matches m
        where m.referrer_id = referrer_profiles.user_id
          and m.candidate_id = (select auth.uid())
      )
    )
  );
