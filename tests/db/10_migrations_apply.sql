-- The schema the app depends on exists, and no public table is left without RLS.
do $$
declare
  t text;
  missing_rls text;
begin
  foreach t in array array['profiles', 'swipes', 'matches', 'chat_messages'] loop
    if to_regclass('public.' || t) is null then
      raise exception 'missing table public.%', t;
    end if;
  end loop;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'matches' and column_name = 'ai_explanation'
  ) then
    raise exception 'matches.ai_explanation missing';
  end if;

  select string_agg(c.relname, ', ') into missing_rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;

  if missing_rls is not null then
    raise exception 'RLS disabled on: %', missing_rls;
  end if;
end $$;
