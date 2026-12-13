#!/usr/bin/env bash
# Throwaway Postgres 17 cluster: shim -> migrations -> helpers -> tests/db/[1-9]*.
# Exits non-zero on the first failing statement. Leaves nothing behind.
#   test-db.sh                 run every DB test
#   test-db.sh --then CMD...   shim + migrations only, then run CMD with $PSQL set
#                              (used by scripts/check-rls-coverage.sh)
set -euo pipefail
export LC_ALL=C  # deterministic filename order for the globs below
shopt -s nullglob

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SYS_BIN=/usr/lib/postgresql/17/bin
LOCAL_BIN="$ROOT/.tools/pg17/usr/lib/postgresql/17/bin"

# Server binaries: $PG_BIN, the system install, or a package extracted into .tools/ (see README).
if [[ -z "${PG_BIN:-}" ]]; then
  if [[ -x "$SYS_BIN/initdb" ]]; then PG_BIN=$SYS_BIN
  elif [[ -x "$LOCAL_BIN/initdb" ]]; then PG_BIN=$LOCAL_BIN
  else
    echo "No Postgres 17 server binaries. Without root, run:" >&2
    echo "  mkdir -p .tools/dl && (cd .tools/dl && apt-get download postgresql-17) && dpkg-deb -x .tools/dl/postgresql-17_*.deb .tools/pg17" >&2
    exit 1
  fi
fi
PSQL_BIN=$(command -v psql || echo "$SYS_BIN/psql")

TMP=$(mktemp -d)
cleanup() {
  "$PG_BIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

# Unix socket only, inside our private mktemp dir, so no port can clash with
# another server; the port number only names the socket file.
PORT=54329

"$PG_BIN/initdb" -D "$TMP/data" -U postgres --auth=trust -E UTF8 --no-locale >"$TMP/initdb.log" 2>&1 \
  || { cat "$TMP/initdb.log" >&2; exit 1; }
"$PG_BIN/pg_ctl" -D "$TMP/data" -l "$TMP/server.log" -w \
  -o "-k $TMP -p $PORT -c listen_addresses='' -c fsync=off -c wal_level=logical" start >/dev/null \
  || { cat "$TMP/server.log" >&2; exit 1; }

export PGOPTIONS="-c client_min_messages=warning"
# Exported for the multi-session *.sh tests.
export PSQL="$PSQL_BIN -X -q -h $TMP -p $PORT -U postgres -d postgres -v ON_ERROR_STOP=1"

run() {
  echo "-> ${1#"$ROOT"/}"
  case "$1" in
    *.sh) bash "$1" >/dev/null ;;
    *) $PSQL -f "$1" >/dev/null ;;
  esac
}

run "$ROOT/tests/db/00_supabase_shim.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do run "$f"; done
if [[ "${1:-}" == "--then" ]]; then
  shift
  "$@"
  exit
fi
# Test helpers that need the schema (tests/db/01-09_*.sql).
for f in "$ROOT"/tests/db/0[1-9]_*.sql; do run "$f"; done
# .sql tests run in one transaction each; .sh tests drive several sessions.
for f in "$ROOT"/tests/db/[1-9]*.{sql,sh}; do run "$f"; done

echo "test:db passed"
