#!/usr/bin/env bash
# Two people like each other at the same moment (two sessions, overlapping
# transactions). Without record_swipe's per-pair lock, each misses the other's
# uncommitted swipe and no match is created. Run by scripts/test-db.sh with $PSQL set.
set -euo pipefail

C=cccccccc-0000-0000-0000-0000000000f1
R=eeeeeeee-0000-0000-0000-0000000000f1

$PSQL <<SQL
insert into auth.users (id) values ('$C'), ('$R');
insert into public.profiles (id, role) values ('$C', 'candidate'), ('$R', 'referrer');
insert into public.candidate_profiles (user_id) values ('$C');
insert into public.referrer_profiles (user_id) values ('$R');
SQL

# Session 1 swipes, then keeps its transaction open for a second.
$PSQL <<SQL &
begin;
set local role service_role;
select public.record_swipe('$C', '$R', true, 70, '{}');
select pg_sleep(1);
commit;
SQL
s1=$!
sleep 0.3

# Session 2 swipes back while session 1 is still uncommitted.
matched=$($PSQL -At <<SQL
set role service_role;
select matched from public.record_swipe('$R', '$C', true, 70, '{}');
SQL
)
wait $s1

rows=$($PSQL -At -c "select count(*) from public.matches where candidate_id = '$C' and status = 'accepted'")
$PSQL -c "delete from public.profiles where id in ('$C', '$R'); delete from auth.users where id in ('$C', '$R');"

if [[ "$matched" != "t" || "$rows" != "1" ]]; then
  echo "simultaneous mutual like: matched=$matched accepted_rows=$rows" >&2
  exit 1
fi
