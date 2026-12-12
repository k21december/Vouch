-- Swipes and mutual matching through record_swipe().
-- Candidates: cccccccc-…-1, -2. Referrers: eeeeeeee-…-1, -2, -3.
begin;

insert into auth.users (id) values
  ('cccccccc-0000-0000-0000-000000000001'), ('cccccccc-0000-0000-0000-000000000002'),
  ('eeeeeeee-0000-0000-0000-000000000001'), ('eeeeeeee-0000-0000-0000-000000000002'),
  ('eeeeeeee-0000-0000-0000-000000000003');
insert into public.profiles (id, role) values
  ('cccccccc-0000-0000-0000-000000000001', 'candidate'), ('cccccccc-0000-0000-0000-000000000002', 'candidate'),
  ('eeeeeeee-0000-0000-0000-000000000001', 'referrer'), ('eeeeeeee-0000-0000-0000-000000000002', 'referrer'),
  ('eeeeeeee-0000-0000-0000-000000000003', 'referrer');
insert into public.candidate_profiles (user_id) values
  ('cccccccc-0000-0000-0000-000000000001'), ('cccccccc-0000-0000-0000-000000000002');
insert into public.referrer_profiles (user_id) values
  ('eeeeeeee-0000-0000-0000-000000000001'), ('eeeeeeee-0000-0000-0000-000000000002'),
  ('eeeeeeee-0000-0000-0000-000000000003');

-- Legacy rows from the old request/accept flow (status derived by the trigger).
insert into public.matches (id, candidate_id, referrer_id, score, candidate_response, referrer_response) values
  ('00000000-0000-0000-0000-00000000aaa1', 'cccccccc-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000002', 10, 'pending', 'pending'),
  ('00000000-0000-0000-0000-00000000aaa2', 'cccccccc-0000-0000-0000-000000000002', 'eeeeeeee-0000-0000-0000-000000000001', 10, 'accepted', 'declined');

-- Signed-in users can't write swipes or call record_swipe.
set local role authenticated;
set local request.jwt.claims = '{"sub":"cccccccc-0000-0000-0000-000000000001","role":"authenticated"}';

do $$
begin
  begin
    insert into public.swipes (swiper_id, target_id, liked)
    values ('cccccccc-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001', true);
    raise exception 'authenticated inserted a swipe';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.record_swipe('cccccccc-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001', true, 99, '{}');
    raise exception 'authenticated executed record_swipe';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';

do $$
declare
  c1 constant uuid := 'cccccccc-0000-0000-0000-000000000001';
  c2 constant uuid := 'cccccccc-0000-0000-0000-000000000002';
  r1 constant uuid := 'eeeeeeee-0000-0000-0000-000000000001';
  r2 constant uuid := 'eeeeeeee-0000-0000-0000-000000000002';
  r3 constant uuid := 'eeeeeeee-0000-0000-0000-000000000003';
  r record;
  first_id uuid;
  n int;
  m public.matches;
begin
  -- One-sided like: no match.
  select * into r from public.record_swipe(c1, r1, true, 87.5, '{"skills": 40}');
  if r.matched or r.match_id is not null then raise exception 'one-sided like matched'; end if;

  -- Reciprocal like: one accepted match carrying the score and breakdown.
  select * into r from public.record_swipe(r1, c1, true, 87.5, '{"skills": 40}');
  if not r.matched or r.match_id is null then raise exception 'mutual like did not match'; end if;
  first_id := r.match_id;

  select count(*) into n from public.matches where candidate_id = c1 and referrer_id = r1;
  select * into m from public.matches where id = first_id;
  if n <> 1 or m.status <> 'accepted' or m.score <> 87.5 or m.breakdown <> '{"skills": 40}'::jsonb
     or m.job_id is not null then
    raise exception 'bad match row: n=% status=% score=% breakdown=%', n, m.status, m.score, m.breakdown;
  end if;

  -- Repeating the swipe returns the same match, no second row.
  select * into r from public.record_swipe(r1, c1, true, 87.5, '{"skills": 40}');
  select count(*) into n from public.matches where candidate_id = c1 and referrer_id = r1;
  if not r.matched or r.match_id <> first_id or n <> 1 then
    raise exception 'repeat swipe: matched=% id=% rows=%', r.matched, r.match_id, n;
  end if;

  -- Legacy pending row becomes accepted, keeps its id.
  perform public.record_swipe(c1, r2, true, 50, '{}');
  select * into r from public.record_swipe(r2, c1, true, 50, '{}');
  select count(*) into n from public.matches where candidate_id = c1 and referrer_id = r2;
  select * into m from public.matches where candidate_id = c1 and referrer_id = r2;
  if not r.matched or r.match_id <> '00000000-0000-0000-0000-00000000aaa1' or n <> 1 or m.status <> 'accepted' then
    raise exception 'legacy pending: matched=% id=% rows=% status=%', r.matched, r.match_id, n, m.status;
  end if;

  -- Legacy declined row too: a fresh mutual like wins.
  perform public.record_swipe(c2, r1, true, 60, '{}');
  select * into r from public.record_swipe(r1, c2, true, 60, '{}');
  select * into m from public.matches where candidate_id = c2 and referrer_id = r1;
  if not r.matched or m.id <> '00000000-0000-0000-0000-00000000aaa2' or m.status <> 'accepted' then
    raise exception 'legacy declined: matched=% status=%', r.matched, m.status;
  end if;

  -- A pass on either side: no match.
  perform public.record_swipe(c1, r3, false, 0, '{}');
  select * into r from public.record_swipe(r3, c1, true, 0, '{}');
  if r.matched then raise exception 'candidate pass still matched'; end if;
  perform public.record_swipe(c2, r3, true, 0, '{}');
  select * into r from public.record_swipe(r3, c2, false, 0, '{}');
  if r.matched then raise exception 'referrer pass still matched'; end if;
  if exists (select 1 from public.matches where referrer_id = r3) then
    raise exception 'pass created a match row';
  end if;

  -- Same-role swipe is rejected.
  begin
    perform public.record_swipe(c1, c2, true, 0, '{}');
    raise exception 'candidate-candidate swipe accepted';
  exception when check_violation then null;
  end;
end $$;

-- Users see only their own swipes.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"cccccccc-0000-0000-0000-000000000001","role":"authenticated"}';

do $$
declare own int; other int;
begin
  select count(*) into own from public.swipes where swiper_id = 'cccccccc-0000-0000-0000-000000000001';
  select count(*) into other from public.swipes where swiper_id <> 'cccccccc-0000-0000-0000-000000000001';
  if own = 0 or other <> 0 then
    raise exception 'swipe visibility: own=% others=%', own, other;
  end if;
end $$;

rollback;
