-- Realtime only streams tables in the supabase_realtime publication.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_messages'
  ) then
    raise exception 'public.chat_messages is not in publication supabase_realtime';
  end if;
end $$;
