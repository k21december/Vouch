-- RLS and the length CHECK on public.chat_messages. Participants C and R on
-- accepted match M; C sent the fixture message. Messages are immutable.
begin;
select tap.fixture();

select tap.as('anon');
select tap.eq(tap.reads($$select id from public.chat_messages$$), -1, 'anon reads chat');
select tap.eq(tap.writes($$insert into public.chat_messages (match_id, sender_id, content) values (tap.id('M'), tap.id('C'), 'x')$$), -1, 'anon sends');

select tap.as('R2');
select tap.eq(tap.reads($$select id from public.chat_messages$$), 0, 'outsider reads chat');
select tap.eq(tap.writes($$insert into public.chat_messages (match_id, sender_id, content) values (tap.id('M'), tap.id('R2'), 'x')$$), -1, 'outsider sends into M');
select tap.eq(tap.writes($$delete from public.chat_messages$$), -1, 'outsider deletes chat');

-- Counterparty R reads C's message, sends as self, can't spoof C or edit C's message.
select tap.as('R');
select tap.eq(tap.reads($$select id from public.chat_messages where match_id = tap.id('M')$$), 1, 'R reads M chat');
select tap.eq(tap.writes($$insert into public.chat_messages (match_id, sender_id, content) values (tap.id('M'), tap.id('R'), 'hi C')$$), 1, 'R sends');
select tap.eq(tap.writes($$insert into public.chat_messages (match_id, sender_id, content) values (tap.id('M'), tap.id('C'), 'spoof')$$), -1, 'R sends as C');
select tap.eq(tap.writes($$update public.chat_messages set content = 'edited' where sender_id = tap.id('C')$$), -1, 'R edits C message');

-- Owner (sender) C: reads both, can't edit or delete own message.
select tap.as('C');
select tap.eq(tap.reads($$select id from public.chat_messages where match_id = tap.id('M')$$), 2, 'C reads M chat');
select tap.eq(tap.writes($$update public.chat_messages set content = 'edited' where sender_id = tap.id('C')$$), -1, 'C edits own message');
select tap.eq(tap.writes($$delete from public.chat_messages where sender_id = tap.id('C')$$), -1, 'C deletes own message');

-- Chat stays closed for a match that isn't accepted.
reset role;
update public.matches set status = 'pending' where id = tap.id('M');
select tap.as('C');
select tap.eq(tap.reads($$select id from public.chat_messages$$), 0, 'C reads chat of pending match');
select tap.eq(tap.writes($$insert into public.chat_messages (match_id, sender_id, content) values (tap.id('M'), tap.id('C'), 'x')$$), -1, 'C sends into pending match');
reset role;
update public.matches set status = 'accepted' where id = tap.id('M');

-- Length CHECK (same rule as the zod schema): 1..2000 chars, not blank.
select tap.as('C');
select tap.eq(tap.writes(format($$insert into public.chat_messages (match_id, sender_id, content) values (tap.id('M'), tap.id('C'), %L)$$, repeat('a', 2000))), 1, '2000 chars accepted');
do $$
declare bad text;
begin
  foreach bad in array array[repeat('a', 2001), '', '   '] loop
    begin
      insert into public.chat_messages (match_id, sender_id, content) values (tap.id('M'), tap.id('C'), bad);
      raise exception 'accepted a % char message', char_length(bad);
    exception when check_violation then null;
    end;
  end loop;
end $$;

rollback;
