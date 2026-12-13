#!/usr/bin/env bash
# Gate: after all migrations, every table in schema public has row-level
# security enabled AND is named in at least one DB test (tests/db/[1-9]*.sql|sh;
# the shim and helper files 0*_ don't count, since the fixture names every table).
# storage.objects must be named too, for the portfolio policies.
#   check-rls-coverage.sh              run the gate
#   check-rls-coverage.sh --self-test  prove the gate fails on a table without RLS
#                                      and on a table no test names
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SELF="$ROOT/scripts/check-rls-coverage.sh"

# Runs inside test-db.sh --then, with $PSQL pointing at the migrated database.
# $EXTRA_SQL lets the self-test add a bad table first.
inner() {
  if [[ -n "${EXTRA_SQL:-}" ]]; then $PSQL -c "$EXTRA_SQL" >/dev/null; fi
  local fail=0 t rls tests
  tests=("$ROOT"/tests/db/[1-9]*.sql "$ROOT"/tests/db/[1-9]*.sh)
  while IFS='|' read -r t rls; do
    [[ -z "$t" ]] && continue
    if [[ "$rls" != "t" ]]; then
      echo "RLS disabled: public.$t" >&2; fail=1
    fi
    if ! grep -qwF "public.$t" "${tests[@]}"; then
      echo "no DB test names public.$t" >&2; fail=1
    fi
  done < <($PSQL -At -F '|' -c "
    select c.relname, c.relrowsecurity from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
    order by 1")
  if ! grep -qwF "storage.objects" "${tests[@]}"; then
    echo "no DB test names storage.objects" >&2; fail=1
  fi
  return $fail
}

case "${1:-}" in
  --inner)
    inner
    ;;
  --self-test)
    if EXTRA_SQL="create table public.zz_no_rls (id int);" \
        bash "$ROOT/scripts/test-db.sh" --then bash "$SELF" --inner >/dev/null 2>&1; then
      echo "self-test: table without RLS passed the gate" >&2; exit 1
    fi
    if EXTRA_SQL="create table public.zz_untested (id int); alter table public.zz_untested enable row level security;" \
        bash "$ROOT/scripts/test-db.sh" --then bash "$SELF" --inner >/dev/null 2>&1; then
      echo "self-test: table no test names passed the gate" >&2; exit 1
    fi
    echo "check-rls-coverage self-test passed"
    ;;
  "")
    bash "$ROOT/scripts/test-db.sh" --then bash "$SELF" --inner >/dev/null
    echo "check-rls-coverage passed"
    ;;
  *) echo "usage: $0 [--self-test]" >&2; exit 2 ;;
esac
