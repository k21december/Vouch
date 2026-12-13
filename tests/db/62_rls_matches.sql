-- RLS on public.matches. Participants: C and R (match M). Only record_swipe
-- (service role) writes matches; users can't insert, update or delete them.
begin;
select tap.fixture();

select tap.as('anon');
select tap.eq(tap.reads($$select id from public.matches$$), 0, 'anon reads matches');
select tap.eq(tap.writes($$insert into public.matches (candidate_id, referrer_id) values (tap.id('C'), tap.id('R2'))$$), -1, 'anon inserts match');
select tap.blocked(tap.writes($$update public.matches set score = 1$$), 'anon updates matches');
select tap.blocked(tap.writes($$delete from public.matches$$), 'anon deletes matches');

-- Outsiders.
select tap.as('R2');
select tap.eq(tap.reads($$select id from public.matches$$), 0, 'R2 reads matches');
select tap.eq(tap.writes($$insert into public.matches (candidate_id, referrer_id, status) values (tap.id('C'), tap.id('R2'), 'accepted')$$), -1, 'R2 creates a match with C');
select tap.blocked(tap.writes($$update public.matches set score = 1 where id = tap.id('M')$$), 'R2 updates M');
select tap.blocked(tap.writes($$delete from public.matches where id = tap.id('M')$$), 'R2 deletes M');
select tap.as('C2');
select tap.eq(tap.reads($$select id from public.matches$$), 0, 'C2 reads matches');

-- Both participants read M; neither can change it (no update grant at all).
select tap.as('C');
select tap.eq(tap.reads($$select id, status, score, ai_explanation from public.matches where id = tap.id('M')$$), 1, 'C reads M');
select tap.eq(tap.writes($$update public.matches set ai_explanation = 'mine' where id = tap.id('M')$$), -1, 'C writes ai_explanation');
select tap.eq(tap.writes($$update public.matches set status = 'declined' where id = tap.id('M')$$), -1, 'C updates status');
select tap.blocked(tap.writes($$delete from public.matches where id = tap.id('M')$$), 'C deletes M');
select tap.as('R');
select tap.eq(tap.reads($$select id from public.matches where id = tap.id('M')$$), 1, 'R reads M');
select tap.eq(tap.writes($$update public.matches set score = 1 where id = tap.id('M')$$), -1, 'R updates score');
select tap.eq(tap.writes($$insert into public.matches (candidate_id, referrer_id, status) values (tap.id('C2'), tap.id('R'), 'accepted')$$), -1, 'R inserts a match');

rollback;
