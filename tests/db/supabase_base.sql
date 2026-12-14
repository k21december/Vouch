-- Non-auth parts of Supabase our migrations need: a storage stub, the realtime
-- publication and Supabase's default grants. Loaded by tests/db/00_supabase_shim.sql
-- (throwaway test DB) and by scripts/local-stack.sh (where GoTrue owns auth).
-- Expects the anon/authenticated/service_role roles to exist already.

-- storage ---------------------------------------------------------------
create schema storage;

create table storage.buckets (
  id text primary key,
  name text,
  public boolean default false
);

create table storage.objects (
  id uuid default gen_random_uuid() primary key,
  bucket_id text,
  name text,
  owner uuid
);
alter table storage.objects enable row level security;

create function storage.foldername(name text) returns text[]
language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;

-- realtime --------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end $$;

-- grants ----------------------------------------------------------------
grant usage on schema public, storage to anon, authenticated, service_role;
grant execute on all functions in schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema storage to authenticated, service_role;

-- Supabase's default: every new table/function/sequence in public is granted
-- to all three API roles, and RLS policies do the real filtering. Copying this
-- matters because 0006 relies on revoking from that default.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
