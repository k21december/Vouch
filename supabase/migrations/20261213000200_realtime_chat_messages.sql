-- Realtime delivers chat inserts only for tables in the supabase_realtime
-- publication. Hosted Supabase creates the publication; a bare Postgres may not.
-- Idempotent: create it if missing, add the table only if it isn't in it yet.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_messages'
  ) then
    alter publication supabase_realtime add table public.chat_messages;
  end if;
end $$;
