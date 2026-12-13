-- RLS on public.candidate_profiles (owner C) and public.referrer_profiles (owner R).
begin;
select tap.fixture();

-- anon: default grants exist, but every policy needs a signed-in user.
select tap.as('anon');
select tap.eq(tap.reads($$select user_id from public.candidate_profiles$$), 0, 'anon reads candidate_profiles');
select tap.eq(tap.reads($$select user_id from public.referrer_profiles$$), 0, 'anon reads referrer_profiles');
select tap.eq(tap.writes($$insert into public.candidate_profiles (user_id) values (gen_random_uuid())$$), -1, 'anon inserts candidate_profiles');
select tap.eq(tap.writes($$insert into public.referrer_profiles (user_id) values (gen_random_uuid())$$), -1, 'anon inserts referrer_profiles');
select tap.blocked(tap.writes($$update public.candidate_profiles set skills = '{x}'$$), 'anon updates candidate_profiles');
select tap.blocked(tap.writes($$update public.referrer_profiles set company = 'x'$$), 'anon updates referrer_profiles');
select tap.blocked(tap.writes($$delete from public.candidate_profiles$$), 'anon deletes candidate_profiles');
select tap.blocked(tap.writes($$delete from public.referrer_profiles$$), 'anon deletes referrer_profiles');

-- Outsider referrer R2: reads visible candidate C (the deck needs it), not hidden C2, not other referrers.
select tap.as('R2');
select tap.eq(tap.reads($$select user_id from public.candidate_profiles where user_id = tap.id('C')$$), 1, 'R2 reads visible candidate row');
select tap.eq(tap.reads($$select user_id from public.candidate_profiles where user_id = tap.id('C2')$$), 0, 'R2 reads hidden candidate row');
select tap.eq(tap.reads($$select user_id from public.referrer_profiles where user_id = tap.id('R')$$), 0, 'R2 reads another referrer row');
select tap.blocked(tap.writes($$update public.candidate_profiles set skills = '{x}' where user_id = tap.id('C')$$), 'R2 updates C row');
select tap.blocked(tap.writes($$update public.referrer_profiles set company = 'x' where user_id = tap.id('R')$$), 'R2 updates R row');
select tap.eq(tap.writes($$insert into public.candidate_profiles (user_id) values (tap.id('R'))$$), -1, 'R2 inserts a row for someone else');

-- Outsider candidate C2: reads visible referrers, not hidden R3, never other candidates.
select tap.as('C2');
select tap.eq(tap.reads($$select user_id from public.referrer_profiles where user_id = tap.id('R2')$$), 1, 'C2 reads visible referrer row');
select tap.eq(tap.reads($$select user_id from public.referrer_profiles where user_id = tap.id('R3')$$), 0, 'C2 reads hidden referrer row');
select tap.eq(tap.reads($$select user_id from public.candidate_profiles where user_id = tap.id('C')$$), 0, 'C2 reads another candidate row');
select tap.blocked(tap.writes($$update public.referrer_profiles set company = 'x' where user_id = tap.id('R2')$$), 'C2 updates R2 row');

-- Counterparties read each other's role rows, even after hiding.
reset role;
update public.profiles set settings = '{"profile_visible": false}' where id in (tap.id('C'), tap.id('R'));
select tap.as('R');
select tap.eq(tap.reads($$select user_id from public.candidate_profiles where user_id = tap.id('C')$$), 1, 'R reads matched C row');
select tap.blocked(tap.writes($$update public.candidate_profiles set skills = '{x}' where user_id = tap.id('C')$$), 'R updates C row');
select tap.as('C');
select tap.eq(tap.reads($$select user_id from public.referrer_profiles where user_id = tap.id('R')$$), 1, 'C reads matched R row');
select tap.blocked(tap.writes($$update public.referrer_profiles set company = 'x' where user_id = tap.id('R')$$), 'C updates R row');

-- Owners: read and update their own row; no delete policy.
select tap.eq(tap.reads($$select user_id from public.candidate_profiles where user_id = tap.id('C')$$), 1, 'C reads own row');
select tap.eq(tap.writes($$update public.candidate_profiles set skills = '{sql,go}' where user_id = tap.id('C')$$), 1, 'C updates own row');
select tap.blocked(tap.writes($$delete from public.candidate_profiles where user_id = tap.id('C')$$), 'C deletes own row');
select tap.as('R');
select tap.eq(tap.reads($$select user_id from public.referrer_profiles where user_id = tap.id('R')$$), 1, 'R reads own row');
select tap.eq(tap.writes($$update public.referrer_profiles set company = 'Acme 2' where user_id = tap.id('R')$$), 1, 'R updates own row');
select tap.blocked(tap.writes($$delete from public.referrer_profiles where user_id = tap.id('R')$$), 'R deletes own row');

rollback;
