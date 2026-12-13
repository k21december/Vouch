-- RLS on public.jobs. Owner = R (job J). R3 is hidden, so job J3 is hidden.
begin;
select tap.fixture();

select tap.as('anon');
select tap.eq(tap.reads($$select id from public.jobs$$), -1, 'anon reads jobs');
select tap.eq(tap.writes($$insert into public.jobs (referrer_id, title, company, description) values (tap.id('R'), 't', 'c', 'd')$$), -1, 'anon posts job');

-- Candidates read jobs of visible referrers, not of hidden ones.
select tap.as('C2');
select tap.eq(tap.reads($$select id from public.jobs where id = tap.id('J')$$), 1, 'candidate reads visible job');
select tap.eq(tap.reads($$select id from public.jobs where id = tap.id('J3')$$), 0, 'candidate reads hidden job');
select tap.eq(tap.writes($$insert into public.jobs (referrer_id, title, company, description) values (tap.id('C2'), 't', 'c', 'd')$$), -1, 'candidate posts job');

-- Outsider referrer R2: the policy checks visibility through profiles, which
-- R2 can't read for another referrer, so other referrers' jobs are invisible.
select tap.as('R2');
select tap.eq(tap.reads($$select id from public.jobs where id = tap.id('J')$$), 0, 'R2 reads J');
select tap.blocked(tap.writes($$update public.jobs set title = 'x' where id = tap.id('J')$$), 'R2 updates J');
select tap.blocked(tap.writes($$delete from public.jobs where id = tap.id('J')$$), 'R2 deletes J');
select tap.eq(tap.writes($$insert into public.jobs (referrer_id, title, company, description) values (tap.id('R'), 't', 'c', 'd')$$), -1, 'R2 posts as R');

-- Counterparty C reads J but can't change it.
select tap.as('C');
select tap.eq(tap.reads($$select id from public.jobs where id = tap.id('J')$$), 1, 'C reads J');
select tap.blocked(tap.writes($$update public.jobs set title = 'x' where id = tap.id('J')$$), 'C updates J');

-- Owner R: full control over own jobs, and can't move a job to someone else.
select tap.as('R');
select tap.eq(tap.writes($$insert into public.jobs (referrer_id, title, company, description) values (tap.id('R'), 't', 'c', 'd')$$), 1, 'R posts job');
select tap.eq(tap.writes($$update public.jobs set title = 'Senior SWE' where id = tap.id('J')$$), 1, 'R updates J');
select tap.eq(tap.writes($$update public.jobs set referrer_id = tap.id('R2') where id = tap.id('J')$$), -1, 'R gives J to R2');
select tap.eq(tap.writes($$delete from public.jobs where id = tap.id('J')$$), 1, 'R deletes J');

-- Hidden owner still sees own job.
select tap.as('R3');
select tap.eq(tap.reads($$select id from public.jobs where id = tap.id('J3')$$), 1, 'R3 reads own hidden job');

rollback;
