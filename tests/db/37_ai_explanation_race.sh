#!/usr/bin/env bash
# Two people open a new match at once and both generate an AI explanation.
# getMatchExplanation writes it with `... where ai_explanation is null`, so the
# first commit wins and the second write changes nothing. Both then read the
# same text. Run by scripts/test-db.sh with $PSQL set.
set -euo pipefail

C=cccccccc-0000-0000-0000-0000000000a1
R=eeeeeeee-0000-0000-0000-0000000000a1
M=00000000-0000-0000-0000-0000000000a1

$PSQL <<SQL
insert into auth.users (id) values ('$C'), ('$R');
insert into public.profiles (id, role) values ('$C', 'candidate'), ('$R', 'referrer');
insert into public.candidate_profiles (user_id) values ('$C');
insert into public.referrer_profiles (user_id) values ('$R');
insert into public.matches (id, candidate_id, referrer_id, status) values ('$M', '$C', '$R', 'accepted');
SQL

# The same statement the server action sends through PostgREST.
write() {
  echo "update public.matches set ai_explanation = '$1' where id = '$M' and ai_explanation is null;"
}

# Session 1 writes first and holds its transaction open.
$PSQL <<SQL &
begin;
set local role service_role;
$(write first)
select pg_sleep(1);
commit;
SQL
s1=$!
sleep 0.3

# Session 2 writes while session 1 is uncommitted: it waits on the row lock,
# then re-checks the WHERE against the committed row and updates nothing.
second=$($PSQL -At <<SQL
set role service_role;
with u as ($(write second | sed 's/;$//') returning 1) select count(*) from u;
SQL
)
wait $s1

final=$($PSQL -At -c "select ai_explanation from public.matches where id = '$M'")
$PSQL -c "delete from public.profiles where id in ('$C', '$R'); delete from auth.users where id in ('$C', '$R');"

if [[ "$final" != "first" || "$second" != "0" ]]; then
  echo "concurrent explanation writes: final=$final second_updated=$second" >&2
  exit 1
fi
