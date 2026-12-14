-- After GoTrue has migrated auth, before supabase/migrations. Same grants the
-- hosted project has on auth, then the non-auth parts shared with test:db.
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
\ir ../../tests/db/supabase_base.sql
