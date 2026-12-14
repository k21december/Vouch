-- First boot of the local stack, before GoTrue migrates. Mirrors the roles the
-- Supabase Postgres image creates. Run as the superuser "postgres".
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
-- PostgREST logs in as authenticator and SET ROLEs to the JWT's role claim.
create role authenticator login noinherit;
grant anon, authenticated, service_role to authenticator;
grant anon, authenticated, service_role to postgres;

-- GoTrue logs in as supabase_auth_admin and owns the auth schema it migrates.
create role supabase_auth_admin login noinherit createrole;
create schema auth authorization supabase_auth_admin;
alter role supabase_auth_admin set search_path = auth;
