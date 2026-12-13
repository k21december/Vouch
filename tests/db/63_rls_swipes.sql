-- RLS on public.swipes. Owner of a swipe = the swiper. Nobody can see who
-- swiped on them, and only record_swipe (service role) writes.
begin;
select tap.fixture();

select tap.as('anon');
select tap.eq(tap.reads($$select swiper_id from public.swipes$$), -1, 'anon reads swipes');
select tap.eq(tap.writes($$insert into public.swipes (swiper_id, target_id, liked) values (tap.id('C2'), tap.id('R'), true)$$), -1, 'anon inserts swipe');
select tap.eq(tap.writes($$delete from public.swipes$$), -1, 'anon deletes swipes');

select tap.as('R2');
select tap.eq(tap.reads($$select swiper_id from public.swipes$$), 0, 'outsider reads swipes');
select tap.eq(tap.writes($$insert into public.swipes (swiper_id, target_id, liked) values (tap.id('R2'), tap.id('C'), true)$$), -1, 'outsider inserts own swipe');

-- Counterparty R sees R's own swipe on C but not C's swipe on R.
select tap.as('R');
select tap.eq(tap.reads($$select 1 from public.swipes where swiper_id = tap.id('C')$$), 0, 'R sees who liked R');
select tap.eq(tap.reads($$select 1 from public.swipes where swiper_id = tap.id('R')$$), 1, 'R reads own swipe');

-- Owner C reads own swipe; can't write, update or delete it directly.
select tap.as('C');
select tap.eq(tap.reads($$select 1 from public.swipes where swiper_id = tap.id('C')$$), 1, 'C reads own swipe');
select tap.eq(tap.writes($$update public.swipes set liked = false where swiper_id = tap.id('C')$$), -1, 'C updates own swipe');
select tap.eq(tap.writes($$delete from public.swipes where swiper_id = tap.id('C')$$), -1, 'C deletes own swipe');
select tap.eq(tap.writes($$insert into public.swipes (swiper_id, target_id, liked) values (tap.id('C'), tap.id('R2'), true)$$), -1, 'C inserts swipe directly');

rollback;
