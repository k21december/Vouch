-- The queries getDeck()/swipe() run with the user's session, using the exact
-- column lists from src/lib/discovery/columns.ts. They must match that file:
-- src/lib/discovery/columns.test.ts fails if a list here and there differ.
-- Candidates: c1 visible, c2 hidden. Referrers: r1 visible, r2 hidden.
begin;

insert into auth.users (id) values
  ('c5000000-0000-0000-0000-000000000001'), ('c5000000-0000-0000-0000-000000000002'),
  ('e5000000-0000-0000-0000-000000000001'), ('e5000000-0000-0000-0000-000000000002');
insert into public.profiles (id, role, email, phone, settings) values
  ('c5000000-0000-0000-0000-000000000001', 'candidate', 'c1@example.com', '555-0001', '{}'),
  ('c5000000-0000-0000-0000-000000000002', 'candidate', 'c2@example.com', '555-0002', '{"profile_visible": false}'),
  ('e5000000-0000-0000-0000-000000000001', 'referrer', 'r1@example.com', '555-0003', '{}'),
  ('e5000000-0000-0000-0000-000000000002', 'referrer', 'r2@example.com', '555-0004', '{"profile_visible": false}');
insert into public.candidate_profiles (user_id) values
  ('c5000000-0000-0000-0000-000000000001'), ('c5000000-0000-0000-0000-000000000002');
insert into public.referrer_profiles (user_id) values
  ('e5000000-0000-0000-0000-000000000001'), ('e5000000-0000-0000-0000-000000000002');
insert into public.jobs (referrer_id, title, company, description) values
  ('e5000000-0000-0000-0000-000000000001', 'Backend Engineer', 'Acme', 'x'),
  ('e5000000-0000-0000-0000-000000000002', 'Hidden Job', 'Secret', 'x');

-- Candidate c1 builds a deck of referrers.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c5000000-0000-0000-0000-000000000001","role":"authenticated"}';

do $$
declare n int;
begin
  -- viewer's own role row
  select count(*) into n from (
    select user_id, seniority, skills, domains, intent_role, intent_role_custom, impact_score, years_working from public.candidate_profiles
    where user_id = 'c5000000-0000-0000-0000-000000000001') s;
  if n <> 1 then raise exception 'candidate cannot read own candidate_profiles row (%)', n; end if;

  select count(*) into n from (select target_id from public.swipes where swiper_id = auth.uid()) s;

  select count(*) into n from (
    select id, role, full_name, first_name, last_name, headline, company, settings, created_at from public.profiles
    where role = 'referrer' and id::text like 'e5%') s;
  if n <> 1 then raise exception 'candidate should see 1 visible referrer profile, saw %', n; end if;

  select count(*) into n from (
    select user_id, company, job_title, seniority, refer_roles, prefer_skills, prefer_domains from public.referrer_profiles
    where user_id = 'e5000000-0000-0000-0000-000000000001') s;
  if n <> 1 then raise exception 'candidate cannot read referrer_profiles (%)', n; end if;

  select count(*) into n from (
    select referrer_id, title, company from public.jobs where referrer_id::text like 'e5%') s;
  if n <> 1 then raise exception 'candidate should see 1 visible job, saw %', n; end if;
end $$;

-- Referrer r1 builds a deck of candidates (needs 0007).
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"e5000000-0000-0000-0000-000000000001","role":"authenticated"}';

do $$
declare n int;
begin
  select count(*) into n from (
    select user_id, company, job_title, seniority, refer_roles, prefer_skills, prefer_domains from public.referrer_profiles
    where user_id = 'e5000000-0000-0000-0000-000000000001') s;
  if n <> 1 then raise exception 'referrer cannot read own referrer_profiles row (%)', n; end if;

  select count(*) into n from (
    select id, role, full_name, first_name, last_name, headline, company, settings, created_at from public.profiles
    where role = 'candidate' and id::text like 'c5%') s;
  if n <> 1 then raise exception 'referrer should see 1 visible candidate profile, saw %', n; end if;

  select count(*) into n from (
    select user_id, seniority, skills, domains, intent_role, intent_role_custom, impact_score, years_working from public.candidate_profiles
    where user_id::text like 'c5%') s;
  if n <> 1 then raise exception 'referrer should see 1 visible candidate_profiles row, saw %', n; end if;

  -- Referrers still can't see other referrers, and PII stays hidden.
  select count(*) into n from public.profiles where id = 'e5000000-0000-0000-0000-000000000002';
  if n <> 0 then raise exception 'referrer can read another referrer profile'; end if;
  begin
    perform email from public.profiles where id = 'c5000000-0000-0000-0000-000000000001';
    raise exception 'referrer read a candidate email';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
