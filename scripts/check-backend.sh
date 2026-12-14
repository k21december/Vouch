#!/usr/bin/env bash
# Phase 1 gate: everything the backend promises, in one command.
#   check-backend.sh              run every check, stop at the first failure
#   check-backend.sh --self-test  prove the AUDIT.md check rejects a file without '## Gaps'
#                                 (the other steps are gates with their own self-tests, or npm scripts)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

check_audit() {
  [[ -f "$1" ]] || { echo "missing $1" >&2; return 1; }
  grep -q '^## Gaps' "$1" || { echo "$1 has no '## Gaps' heading" >&2; return 1; }
}

if [[ "${1:-}" == "--self-test" ]]; then
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  printf '# Audit\n## Features\n' >"$tmp/AUDIT.md"
  if check_audit "$tmp/AUDIT.md" 2>/dev/null; then echo "self-test: audit without Gaps passed" >&2; exit 1; fi
  if check_audit "$tmp/missing.md" 2>/dev/null; then echo "self-test: missing audit passed" >&2; exit 1; fi
  printf '## Gaps\n' >>"$tmp/AUDIT.md"
  check_audit "$tmp/AUDIT.md" || { echo "self-test: good audit failed" >&2; exit 1; }
  echo "check-backend self-test passed"; exit 0
fi

step() { echo; echo "== $*"; "$@"; }
step npm run lint
step npm run typecheck
step npm test
step npm run test:db
step bash scripts/check-migrations.sh
step bash scripts/check-migrations.sh --self-test
step bash scripts/check-rls-coverage.sh
step bash scripts/check-rls-coverage.sh --self-test
step env NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=dummy npm run build
step check_audit AUDIT.md
echo; echo "check-backend passed"
