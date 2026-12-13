-- Helpers for the RLS tests (tests/db/6*_rls_*.sql). Loaded after the
-- migrations by scripts/test-db.sh. Everything here is test-only.
--
-- tap.reads(q)  -> rows the CURRENT role sees from query q, or -1 if denied
-- tap.writes(q) -> rows the CURRENT role changed with statement q, or -1 if denied
-- "Denied" covers both a missing grant and an RLS WITH CHECK failure (42501).
-- Both are SECURITY INVOKER, so they run with whatever role the test switched to.
create schema tap;
grant usage on schema tap to anon, authenticated, service_role;

create function tap.reads(q text) returns int language plpgsql as $$
declare n int;
begin
  execute 'select count(*) from (' || q || ') s' into n;
  return n;
exception when insufficient_privilege then
  return -1;
end $$;

create function tap.writes(q text) returns int language plpgsql as $$
declare n int;
begin
  execute q;
  get diagnostics n = row_count;
  return n;
exception when insufficient_privilege then
  return -1;
end $$;

create function tap.eq(got int, want int, what text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '%: got %, want %', what, got, want;
  end if;
end $$;

-- "May not write": denied outright, or allowed by grant but 0 rows by RLS.
create function tap.blocked(got int, what text) returns void language plpgsql as $$
begin
  if got > 0 then raise exception '%: changed % rows, expected none', what, got; end if;
end $$;

-- Fixture ids by name, so tests read as tap.id('C') instead of a raw uuid.
create function tap.id(who text) returns uuid language sql immutable as $$
  select case who
    when 'C'  then '0c000000-0000-0000-0000-000000000001'
    when 'C2' then '0c000000-0000-0000-0000-000000000002'
    when 'R'  then '0e000000-0000-0000-0000-000000000001'
    when 'R2' then '0e000000-0000-0000-0000-000000000002'
    when 'R3' then '0e000000-0000-0000-0000-000000000003'
    when 'M'  then '0a000000-0000-0000-0000-000000000001'
    when 'J'  then '0b000000-0000-0000-0000-000000000001'
    when 'J3' then '0b000000-0000-0000-0000-000000000003'
  end::uuid
$$;

-- Act as 'anon', 'service', or a fixture user name ('C', 'R2', ...), for the
-- rest of the transaction. Same as SET LOCAL ROLE + request.jwt.claims, which
-- is what PostgREST does per request. RESET first: anon can't switch to authenticated.
create function tap.as(who text) returns void language plpgsql as $$
begin
  execute 'set local role none';
  if who = 'anon' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    execute 'set local role anon';
  elsif who = 'service' then
    perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
    execute 'set local role service_role';
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', tap.id(who), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
end $$;

grant execute on all functions in schema tap to anon, authenticated, service_role;

-- Shared cast, inserted as the superuser inside each test's transaction:
--   C  0c..01 candidate, visible   -- the usual "owner"
--   R  0e..01 referrer, visible    -- C's counterparty: accepted match M
--   C2 0c..02 candidate, HIDDEN    -- outsider candidate, no match
--   R2 0e..02 referrer, visible    -- outsider referrer, no match
--   R3 0e..03 referrer, HIDDEN     -- for referrer-visibility checks
--   M  0a..01 accepted match C-R, one chat message from C, swipes both ways
--   J  0b..01 job by R, J3 0b..03 job by hidden R3
--   events: one for C, one for R
--   storage: portfolios/C/cv.pdf, portfolios/C2/cv.pdf
create function tap.fixture() returns void language sql as $$
  insert into auth.users (id, email) values
    ('0c000000-0000-0000-0000-000000000001', 'c@example.com'),
    ('0c000000-0000-0000-0000-000000000002', 'c2@example.com'),
    ('0e000000-0000-0000-0000-000000000001', 'r@example.com'),
    ('0e000000-0000-0000-0000-000000000002', 'r2@example.com'),
    ('0e000000-0000-0000-0000-000000000003', 'r3@example.com');
  insert into public.profiles (id, role, full_name, email, phone, settings) values
    ('0c000000-0000-0000-0000-000000000001', 'candidate', 'Cam', 'c@example.com', '555-0101', '{"profile_visible": true}'),
    ('0c000000-0000-0000-0000-000000000002', 'candidate', 'Cy', 'c2@example.com', '555-0102', '{"profile_visible": false}'),
    ('0e000000-0000-0000-0000-000000000001', 'referrer', 'Rae', 'r@example.com', '555-0201', '{"profile_visible": true}'),
    ('0e000000-0000-0000-0000-000000000002', 'referrer', 'Rio', 'r2@example.com', '555-0202', '{"profile_visible": true}'),
    ('0e000000-0000-0000-0000-000000000003', 'referrer', 'Ren', 'r3@example.com', '555-0203', '{"profile_visible": false}');
  insert into public.candidate_profiles (user_id, skills) values
    ('0c000000-0000-0000-0000-000000000001', '{sql}'),
    ('0c000000-0000-0000-0000-000000000002', '{go}');
  insert into public.referrer_profiles (user_id, company) values
    ('0e000000-0000-0000-0000-000000000001', 'Acme'),
    ('0e000000-0000-0000-0000-000000000002', 'Globex'),
    ('0e000000-0000-0000-0000-000000000003', 'Initech');
  insert into public.matches (id, candidate_id, referrer_id, status, score) values
    ('0a000000-0000-0000-0000-000000000001', '0c000000-0000-0000-0000-000000000001', '0e000000-0000-0000-0000-000000000001', 'accepted', 0.8);
  insert into public.swipes (swiper_id, target_id, liked) values
    ('0c000000-0000-0000-0000-000000000001', '0e000000-0000-0000-0000-000000000001', true),
    ('0e000000-0000-0000-0000-000000000001', '0c000000-0000-0000-0000-000000000001', true);
  insert into public.chat_messages (match_id, sender_id, content) values
    ('0a000000-0000-0000-0000-000000000001', '0c000000-0000-0000-0000-000000000001', 'hello');
  insert into public.jobs (id, referrer_id, title, company, description) values
    ('0b000000-0000-0000-0000-000000000001', '0e000000-0000-0000-0000-000000000001', 'SWE', 'Acme', 'x'),
    ('0b000000-0000-0000-0000-000000000003', '0e000000-0000-0000-0000-000000000003', 'Hidden', 'Initech', 'x');
  insert into public.events (user_id, type) values
    ('0c000000-0000-0000-0000-000000000001', 'swipe'),
    ('0e000000-0000-0000-0000-000000000001', 'swipe');
  insert into storage.objects (bucket_id, name) values
    ('portfolios', '0c000000-0000-0000-0000-000000000001/cv.pdf'),
    ('portfolios', '0c000000-0000-0000-0000-000000000002/cv.pdf');
$$;
