-- The DB enforces the same rule as the sendMessage zod schema: 1..2000
-- characters and not only whitespace. zod gives a friendly error; this CHECK
-- holds even for a write that skips the server action (PostgREST, SQL editor).
alter table public.chat_messages drop constraint if exists chat_messages_content_check;
alter table public.chat_messages drop constraint if exists chat_messages_content_length;
alter table public.chat_messages
  add constraint chat_messages_content_length
  check (char_length(content) between 1 and 2000 and btrim(content) <> '');

-- Messages are immutable. Supabase's default "grant all" left update/delete
-- in place, so only the absence of a policy blocked them; remove the grants too.
revoke update, delete on table public.chat_messages from anon, authenticated;
