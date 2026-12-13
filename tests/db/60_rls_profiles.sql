-- RLS + column grants on public.profiles. Owner = C. Counterparty = R
-- (accepted match). Outsiders: R2 (referrer, no match), C2 (hidden candidate).
-- email/phone come back to nobody but the owner, and to the owner only via
-- get_my_contact().
begin;
select tap.fixture();

-- anon: no select grant at all; writes blocked.
select tap.as('anon');
select tap.eq(tap.reads($$select id from public.profiles$$), -1, 'anon select profiles');
select tap.eq(tap.reads($$select email from public.profiles$$), -1, 'anon select email');
select tap.eq(tap.writes($$insert into public.profiles (id, role) values (gen_random_uuid(), 'candidate')$$), -1, 'anon insert');
select tap.blocked(tap.writes($$update public.profiles set full_name = 'x'$$), 'anon update');
select tap.blocked(tap.writes($$delete from public.profiles$$), 'anon delete');
select tap.eq(tap.reads($$select * from public.get_my_contact()$$), -1, 'anon get_my_contact');

-- Outsider referrer R2: sees visible candidate C, not hidden C2, not other referrers.
select tap.as('R2');
select tap.eq(tap.reads($$select id from public.profiles where id = tap.id('C')$$), 1, 'R2 reads visible candidate');
select tap.eq(tap.reads($$select id from public.profiles where id = tap.id('C2')$$), 0, 'R2 reads hidden candidate');
select tap.eq(tap.reads($$select id from public.profiles where id = tap.id('R')$$), 0, 'R2 reads another referrer');
select tap.eq(tap.reads($$select email from public.profiles where id = tap.id('C')$$), -1, 'R2 reads C email');
select tap.eq(tap.reads($$select phone from public.profiles where id = tap.id('C')$$), -1, 'R2 reads C phone');
select tap.blocked(tap.writes($$update public.profiles set full_name = 'x' where id = tap.id('C')$$), 'R2 updates C');
select tap.blocked(tap.writes($$delete from public.profiles where id = tap.id('C')$$), 'R2 deletes C');
select tap.eq(tap.writes($$insert into public.profiles (id, role) values (tap.id('C'), 'referrer')$$), -1, 'R2 inserts as C');

-- Outsider candidate C2 (hidden): sees visible referrers, never other candidates.
select tap.as('C2');
select tap.eq(tap.reads($$select id from public.profiles where id = tap.id('R2')$$), 1, 'C2 reads visible referrer');
select tap.eq(tap.reads($$select id from public.profiles where id = tap.id('R3')$$), 0, 'C2 reads hidden referrer');
select tap.eq(tap.reads($$select id from public.profiles where id = tap.id('C')$$), 0, 'C2 reads another candidate');

-- Counterparty R: reads C's public columns, still not email/phone.
select tap.as('R');
select tap.eq(tap.reads($$select id, full_name from public.profiles where id = tap.id('C')$$), 1, 'R reads matched C');
select tap.eq(tap.reads($$select email from public.profiles where id = tap.id('C')$$), -1, 'R reads C email');
select tap.eq(tap.reads($$select phone from public.profiles where id = tap.id('C')$$), -1, 'R reads C phone');
select tap.blocked(tap.writes($$update public.profiles set full_name = 'x' where id = tap.id('C')$$), 'R updates C');

-- A match keeps the counterparty readable after C hides their profile.
reset role;
update public.profiles set settings = '{"profile_visible": false}' where id = tap.id('C');
select tap.as('R');
select tap.eq(tap.reads($$select id from public.profiles where id = tap.id('C')$$), 1, 'R reads matched C after hide');
select tap.as('R2');
select tap.eq(tap.reads($$select id from public.profiles where id = tap.id('C')$$), 0, 'R2 reads C after hide');

-- Owner C: reads and updates own public columns, contact only via get_my_contact().
select tap.as('C');
select tap.eq(tap.reads($$select id, full_name, settings from public.profiles where id = tap.id('C')$$), 1, 'C reads own row');
select tap.eq(tap.reads($$select email from public.profiles where id = tap.id('C')$$), -1, 'C selects own email column');
select tap.eq(tap.reads($$select * from public.get_my_contact() where email = 'c@example.com' and phone = '555-0101'$$), 1, 'C get_my_contact');
select tap.eq(tap.reads($$select * from public.get_my_contact()$$), 1, 'get_my_contact returns one row');
select tap.eq(tap.writes($$update public.profiles set full_name = 'Cam 2' where id = tap.id('C')$$), 1, 'C updates own row');
select tap.eq(tap.writes($$update public.profiles set phone = '555-9999' where id = tap.id('C')$$), 1, 'C updates own phone');
select tap.blocked(tap.writes($$delete from public.profiles where id = tap.id('C')$$), 'C deletes own row (account deletion goes through auth)');
-- Role is fixed once set.
do $$ begin
  update public.profiles set role = 'referrer' where id = tap.id('C');
  raise exception 'C changed own role';
exception when raise_exception then
  if sqlerrm = 'C changed own role' then raise; end if;
end $$;

rollback;
