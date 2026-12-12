-- Referrers need to see candidates to swipe on them. Until now a referrer
-- could only read a candidate's rows after a match existed (the old flow had
-- the candidate request first). This mirrors the candidate-side policy:
-- visible candidates, read by signed-in referrers. email/phone stay hidden by
-- the column grants from 0006.

drop policy if exists "Referrers can read visible candidate profiles" on public.profiles;
create policy "Referrers can read visible candidate profiles"
  on public.profiles for select
  to authenticated
  using (
    role = 'candidate'
    and coalesce((settings ->> 'profile_visible')::boolean, true)
    and private.current_user_role() = 'referrer'
  );

-- candidate_profiles has no settings column, so visibility comes from the
-- owner's profiles row. Definer helper so the check doesn't depend on the
-- caller's own read access to profiles.
create or replace function private.is_visible_candidate(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_user
      and p.role = 'candidate'
      and coalesce((p.settings ->> 'profile_visible')::boolean, true)
  );
$$;

revoke all on function private.is_visible_candidate(uuid) from public, anon;
grant execute on function private.is_visible_candidate(uuid) to authenticated, service_role;

drop policy if exists "Referrers can read visible candidate role profiles" on public.candidate_profiles;
create policy "Referrers can read visible candidate role profiles"
  on public.candidate_profiles for select
  to authenticated
  using (
    private.current_user_role() = 'referrer'
    and private.is_visible_candidate(user_id)
  );
