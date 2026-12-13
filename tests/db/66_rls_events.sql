-- RLS on public.events. Written only by the server (service role); a user
-- reads their own rows (the AI cap and /admin/debug count them).
begin;
select tap.fixture();

select tap.as('anon');
select tap.eq(tap.reads($$select id from public.events$$), 0, 'anon reads events');
select tap.eq(tap.writes($$insert into public.events (user_id, type) values (null, 'x')$$), -1, 'anon inserts event');

select tap.as('R2');
select tap.eq(tap.reads($$select id from public.events$$), 0, 'outsider reads events');

-- Counterparty R sees only R's own event, not C's.
select tap.as('R');
select tap.eq(tap.reads($$select id from public.events where user_id = tap.id('C')$$), 0, 'R reads C events');

-- Owner C: reads own; can't insert (not even own, so nobody can pad or forge
-- ai_call counts), update or delete.
select tap.as('C');
select tap.eq(tap.reads($$select id from public.events where user_id = tap.id('C')$$), 1, 'C reads own events');
select tap.eq(tap.writes($$insert into public.events (user_id, type) values (tap.id('C'), 'ai_call')$$), -1, 'C inserts own event');
select tap.eq(tap.writes($$update public.events set type = 'x' where user_id = tap.id('C')$$), -1, 'C updates own event');
select tap.eq(tap.writes($$delete from public.events where user_id = tap.id('C')$$), -1, 'C deletes own events');

-- The server's path.
select tap.as('service');
select tap.eq(tap.writes($$insert into public.events (user_id, type) values (tap.id('C'), 'ai_call')$$), 1, 'service role logs event');

rollback;
