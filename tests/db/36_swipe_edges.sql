-- record_swipe edge cases: a repeated swipe and a swipe on yourself.
begin;
select tap.fixture();
select tap.as('service');

do $$
declare n int; r record;
begin
  -- Same swipe twice (double tap, retry): one row, no error, still no match.
  perform public.record_swipe(tap.id('C2'), tap.id('R2'), true, 0.5, '{}');
  select * into r from public.record_swipe(tap.id('C2'), tap.id('R2'), true, 0.5, '{}');
  select count(*) into n from public.swipes where swiper_id = tap.id('C2') and target_id = tap.id('R2');
  if n <> 1 or r.matched then raise exception 'duplicate swipe: rows=% matched=%', n, r.matched; end if;

  -- Changing your mind overwrites the same row.
  perform public.record_swipe(tap.id('C2'), tap.id('R2'), false, 0.5, '{}');
  select count(*) into n from public.swipes where swiper_id = tap.id('C2') and target_id = tap.id('R2') and not liked;
  if n <> 1 then raise exception 'pass after like did not overwrite (rows=%)', n; end if;

  -- Swiping on yourself is rejected by record_swipe...
  begin
    perform public.record_swipe(tap.id('C'), tap.id('C'), true, 1, '{}');
    raise exception 'self swipe accepted';
  exception when check_violation then null;
  end;

  -- ...and by the table itself.
  begin
    insert into public.swipes (swiper_id, target_id, liked) values (tap.id('R'), tap.id('R'), true);
    raise exception 'self swipe row inserted';
  exception when check_violation then null;
  end;
end $$;

rollback;
