-- email/phone are hidden from everyone but the owner.
-- A = aaaaaaaa-… (referrer, visible to candidates), B = bbbbbbbb-… (candidate).
begin;

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.com'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'b@example.com');
insert into public.profiles (id, role, full_name, email, phone) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'referrer', 'Ada Ref', 'a@example.com', '+1-555-0001'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'candidate', 'Bo Cand', 'b@example.com', '+1-555-0002');

-- As B: can read A's public columns, not A's email or phone.
set local role authenticated;
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000001","role":"authenticated"}';

do $$
declare v text;
begin
  select full_name || '/' || role into v from public.profiles
  where id = 'aaaaaaaa-0000-0000-0000-000000000001';
  if v is distinct from 'Ada Ref/referrer' then
    raise exception 'B should read A''s name and role, got %', v;
  end if;

  begin
    perform email from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001';
    raise exception 'B read A''s email';
  exception when insufficient_privilege then null;
  end;

  begin
    perform phone from public.profiles;
    raise exception 'B read phone';
  exception when insufficient_privilege then null;
  end;

  -- Even your own email isn't a column read; it goes through get_my_contact().
  begin
    perform * from public.profiles where id = 'bbbbbbbb-0000-0000-0000-000000000001';
    raise exception 'select * on profiles should fail';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Onboarding as the app does it: upsert public columns (PostgREST: insert … on
-- conflict (id) do update, no returning), then a plain update for email/phone.
do $$
declare p text;
begin
  insert into public.profiles (id, full_name, portfolio, role, previous_state)
  values ('bbbbbbbb-0000-0000-0000-000000000001', 'Bo Renamed', null, 'candidate', 'onboarding_completed')
  on conflict (id) do update set
    full_name = excluded.full_name, portfolio = excluded.portfolio,
    role = excluded.role, previous_state = excluded.previous_state;

  update public.profiles set email = 'b@example.com', phone = '+1-555-0003'
  where id = 'bbbbbbbb-0000-0000-0000-000000000001';

  select phone into p from public.get_my_contact();
  if p is distinct from '+1-555-0003' then raise exception 'B''s phone update not saved: %', p; end if;

  -- Upserting email itself is what the column grant forbids.
  begin
    insert into public.profiles (id, email, role) values ('bbbbbbbb-0000-0000-0000-000000000001', 'x@example.com', 'candidate')
    on conflict (id) do update set email = excluded.email;
    raise exception 'upsert of email should need a select grant';
  exception when insufficient_privilege then null;
  end;
end $$;

-- As A: get_my_contact() returns only A's own row.
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';

do $$
declare n int; e text; p text;
begin
  select count(*) into n from public.get_my_contact();
  select email, phone into e, p from public.get_my_contact();
  if n <> 1 or e <> 'a@example.com' or p <> '+1-555-0001' then
    raise exception 'get_my_contact for A returned % rows, %, %', n, e, p;
  end if;
end $$;

-- anon: no email, no rows, no contact function.
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

do $$
begin
  begin
    perform email from public.profiles;
    raise exception 'anon read email';
  exception when insufficient_privilege then null;
  end;

  begin
    perform * from public.get_my_contact();
    raise exception 'anon executed get_my_contact';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
