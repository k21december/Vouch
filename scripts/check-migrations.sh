#!/usr/bin/env bash
# Gate: every supabase/migrations file is named YYYYMMDDHHMMSS_<name>.sql (the
# Supabase CLI's format) and versions are unique and strictly increasing.
# Usage: check-migrations.sh [dir]   |   check-migrations.sh --self-test
set -euo pipefail
export LC_ALL=C

check_dir() {
  local dir=$1 prev="" fail=0 n=0 f base version
  for f in "$dir"/*; do
    [[ -e "$f" ]] || continue
    base=$(basename "$f")
    n=$((n + 1))
    if [[ ! "$base" =~ ^[0-9]{14}_[a-z0-9_]+\.sql$ ]]; then
      echo "bad migration name: $base" >&2; fail=1; continue
    fi
    version=${base%%_*}
    # Glob order is lexical; equal-width digit strings compare correctly as text.
    if [[ -n "$prev" && ! "$version" > "$prev" ]]; then
      echo "version $version is not greater than $prev ($base)" >&2; fail=1
    fi
    prev=$version
  done
  if (( n == 0 )); then echo "no migrations in $dir" >&2; fail=1; fi
  return $fail
}

if [[ "${1:-}" == "--self-test" ]]; then
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  mkdir "$tmp/good" "$tmp/badname" "$tmp/dup"
  touch "$tmp/good/20250101000000_a.sql" "$tmp/good/20250101000100_b.sql"
  touch "$tmp/badname/20250101000000_a.sql" "$tmp/badname/0000b_add.sql"
  touch "$tmp/dup/20250101000000_a.sql" "$tmp/dup/20250101000000_b.sql"
  check_dir "$tmp/good" || { echo "self-test: good dir rejected" >&2; exit 1; }
  if check_dir "$tmp/badname" 2>/dev/null; then echo "self-test: bad name accepted" >&2; exit 1; fi
  if check_dir "$tmp/dup" 2>/dev/null; then echo "self-test: duplicate version accepted" >&2; exit 1; fi
  echo "check-migrations self-test passed"
  exit 0
fi

DIR=${1:-"$(cd "$(dirname "$0")/.." && pwd)/supabase/migrations"}
check_dir "$DIR"
echo "check-migrations passed ($(ls "$DIR" | wc -l) files)"
