-- Chat is open only to the two participants of an accepted match.
-- C = cccccccc-…-1, R = eeeeeeee-…-1 (accepted match M1); R2 = eeeeeeee-…-2
-- (pending match M2 with C); X = cccccccc-…-9 is unrelated.
begin;

insert into auth.users (id) values
  ('cccccccc-0000-0000-0000-000000000001'), ('cccccccc-0000-0000-0000-000000000009'),
  ('eeeeeeee-0000-0000-0000-000000000001'), ('eeeeeeee-0000-0000-0000-000000000002');
insert into public.profiles (id, role) values
  ('cccccccc-0000-0000-0000-000000000001', 'candidate'), ('cccccccc-0000-0000-0000-000000000009', 'candidate'),
  ('eeeeeeee-0000-0000-0000-000000000001', 'referrer'), ('eeeeeeee-0000-0000-0000-000000000002', 'referrer');
insert into public.candidate_profiles (user_id) values
  ('cccccccc-0000-0000-0000-000000000001'), ('cccccccc-0000-0000-0000-000000000009');
insert into public.referrer_profiles (user_id) values
  ('eeeeeeee-0000-0000-0000-000000000001'), ('eeeeeeee-0000-0000-0000-000000000002');
insert into public.matches (id, candidate_id, referrer_id, score, candidate_response, referrer_response) values
  ('00000000-0000-0000-0000-0000000000e1', 'cccccccc-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001', 80, 'accepted', 'accepted'),
  ('00000000-0000-0000-0000-0000000000e2', 'cccccccc-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000002', 80, 'accepted', 'pending');

set local role authenticated;

-- C writes and reads in the accepted match; can't post to the pending one.
set local request.jwt.claims = '{"sub":"cccccccc-0000-0000-0000-000000000001","role":"authenticated"}';
do $$
declare n int;
begin
  insert into public.chat_messages (match_id, sender_id, content)
  values ('00000000-0000-0000-0000-0000000000e1', 'cccccccc-0000-0000-0000-000000000001', 'hi from C');

  select count(*) into n from public.chat_messages where match_id = '00000000-0000-0000-0000-0000000000e1';
  if n <> 1 then raise exception 'C sees % messages, expected 1', n; end if;

  begin
    insert into public.chat_messages (match_id, sender_id, content)
    values ('00000000-0000-0000-0000-0000000000e2', 'cccccccc-0000-0000-0000-000000000001', 'too early');
    raise exception 'C posted in a pending match';
  exception when insufficient_privilege then null;
  end;
end $$;

-- R reads C's message but can't post as C.
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000001","role":"authenticated"}';
do $$
declare n int;
begin
  select count(*) into n from public.chat_messages where match_id = '00000000-0000-0000-0000-0000000000e1';
  if n <> 1 then raise exception 'R sees % messages, expected 1', n; end if;

  begin
    insert into public.chat_messages (match_id, sender_id, content)
    values ('00000000-0000-0000-0000-0000000000e1', 'cccccccc-0000-0000-0000-000000000001', 'spoofed');
    raise exception 'R posted as C';
  exception when insufficient_privilege then null;
  end;
end $$;

-- X neither reads nor writes.
set local request.jwt.claims = '{"sub":"cccccccc-0000-0000-0000-000000000009","role":"authenticated"}';
do $$
declare n int;
begin
  select count(*) into n from public.chat_messages;
  if n <> 0 then raise exception 'outsider sees % messages', n; end if;

  begin
    insert into public.chat_messages (match_id, sender_id, content)
    values ('00000000-0000-0000-0000-0000000000e1', 'cccccccc-0000-0000-0000-000000000009', 'let me in');
    raise exception 'outsider posted';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
