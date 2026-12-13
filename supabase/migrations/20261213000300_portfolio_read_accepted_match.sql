-- Decision: a candidate's portfolio file is readable by the candidate and by
-- referrers they have an accepted match with. A referrer reviewing someone
-- they matched with is the reason the upload exists. The previous policy
-- accepted any matches row, including pending or declined ones.
drop policy if exists "Matched referrers read candidate portfolios" on storage.objects;
create policy "Matched referrers read candidate portfolios"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'portfolios'
    and exists (
      select 1 from public.matches m
      where m.referrer_id = (select auth.uid())
        and m.status = 'accepted'
        and (storage.foldername(name))[1] = m.candidate_id::text
    )
  );
