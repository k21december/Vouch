-- storage.objects rows in the private 'portfolios' bucket. Path = <user id>/<file>.
-- Readable by the owner and by referrers with an ACCEPTED match; writable by the owner only.
begin;
select tap.fixture();

select tap.as('anon');
select tap.eq(tap.reads($$select id from storage.objects where bucket_id = 'portfolios'$$), -1, 'anon reads portfolios');

-- Outsiders: referrer without a match, and another candidate.
select tap.as('R2');
select tap.eq(tap.reads($$select id from storage.objects where bucket_id = 'portfolios'$$), 0, 'R2 reads portfolios');
select tap.eq(tap.writes($$insert into storage.objects (bucket_id, name) values ('portfolios', tap.id('C') || '/evil.pdf')$$), -1, 'R2 uploads into C folder');
select tap.blocked(tap.writes($$delete from storage.objects where bucket_id = 'portfolios'$$), 'R2 deletes portfolios');
select tap.as('C2');
select tap.eq(tap.reads($$select id from storage.objects where name like tap.id('C') || '/%'$$), 0, 'C2 reads C portfolio');

-- Counterparty R: reads C's file only (not C2's); can't change it.
select tap.as('R');
select tap.eq(tap.reads($$select id from storage.objects where name like tap.id('C') || '/%'$$), 1, 'R reads matched C portfolio');
select tap.eq(tap.reads($$select id from storage.objects where name like tap.id('C2') || '/%'$$), 0, 'R reads C2 portfolio');
select tap.blocked(tap.writes($$update storage.objects set name = name || '.x' where name like tap.id('C') || '/%'$$), 'R renames C file');
select tap.blocked(tap.writes($$delete from storage.objects where name like tap.id('C') || '/%'$$), 'R deletes C file');

-- A pending match is not enough.
reset role;
update public.matches set status = 'pending' where id = tap.id('M');
select tap.as('R');
select tap.eq(tap.reads($$select id from storage.objects where name like tap.id('C') || '/%'$$), 0, 'R reads C portfolio on pending match');
reset role;
update public.matches set status = 'accepted' where id = tap.id('M');

-- Owner C: read, upload into own folder only, replace and delete own files.
select tap.as('C');
select tap.eq(tap.reads($$select id from storage.objects where bucket_id = 'portfolios'$$), 1, 'C reads own portfolio only');
select tap.eq(tap.writes($$insert into storage.objects (bucket_id, name) values ('portfolios', tap.id('C') || '/v2.pdf')$$), 1, 'C uploads');
select tap.eq(tap.writes($$insert into storage.objects (bucket_id, name) values ('portfolios', tap.id('C2') || '/x.pdf')$$), -1, 'C uploads into C2 folder');
select tap.eq(tap.writes($$update storage.objects set name = tap.id('C') || '/v3.pdf' where name = tap.id('C') || '/v2.pdf'$$), 1, 'C renames own file');
select tap.eq(tap.writes($$update storage.objects set name = tap.id('C2') || '/v3.pdf' where name = tap.id('C') || '/v3.pdf'$$), -1, 'C moves file into C2 folder');
select tap.eq(tap.writes($$delete from storage.objects where name like tap.id('C') || '/%'$$), 2, 'C deletes own files');

rollback;
