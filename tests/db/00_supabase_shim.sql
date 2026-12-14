-- Minimal stand-in for the parts of Supabase our migrations and tests touch.
-- Not a full Supabase: no GoTrue, PostgREST or Realtime server. Run as the
-- cluster superuser, which test-db.sh names "postgres" like on Supabase.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
-- PostgREST connects as "authenticator" and switches into these roles; tests use SET ROLE.
grant anon, authenticated, service_role to postgres;

-- auth ------------------------------------------------------------------
create schema auth;

create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb default '{}'
);

create function auth.jwt() returns jsonb
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

create function auth.uid() returns uuid
language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;

create function auth.role() returns text
language sql stable as $$
  select auth.jwt() ->> 'role'
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;

-- storage, realtime publication, default grants: shared with the local stack.
\ir supabase_base.sql
