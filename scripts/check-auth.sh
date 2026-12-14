#!/usr/bin/env bash
# Phase 2 gate: backend checks, then the auth flows end to end against the
# Docker-free local stack and a production build of the app on :3100.
#   check-auth.sh              run everything; always tears the stack down
#   check-auth.sh --self-test  boot the same stack, run the integration suite
#                              with a wrong anon key, and fail if it passes
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
SELF_TEST=0
[[ "${1:-}" == "--self-test" ]] && SELF_TEST=1
APP_PORT=3100
APP_PID=""

cleanup() {
  local rc=$?
  if [[ -n "$APP_PID" ]]; then
    kill -TERM -- "-$APP_PID" 2>/dev/null || true
    for _ in $(seq 50); do kill -0 "$APP_PID" 2>/dev/null || break; sleep 0.2; done
    kill -KILL -- "-$APP_PID" 2>/dev/null || true
  fi
  bash scripts/local-stack.sh down || true
  exit $rc
}
trap cleanup EXIT

step() { echo; echo "== $*"; "$@"; }

[[ $SELF_TEST == 1 ]] || step bash scripts/check-backend.sh
step bash scripts/local-stack.sh reset
step bash scripts/local-stack.sh up
set -a; source .env.e2e; set +a

step npx next build
mkdir -p .tools/run
setsid node_modules/.bin/next start -p $APP_PORT >.tools/run/app.log 2>&1 </dev/null &
APP_PID=$!
echo "app pid $APP_PID, log .tools/run/app.log"
for i in $(seq 120); do
  curl -fsS "http://localhost:$APP_PORT/api/health" 2>/dev/null | grep -q '"ok":true' && break
  kill -0 "$APP_PID" 2>/dev/null || { tail -n 30 .tools/run/app.log >&2; echo "app exited" >&2; exit 1; }
  [[ $i == 120 ]] && { tail -n 30 .tools/run/app.log >&2; echo "/api/health never reported ok" >&2; exit 1; }
  sleep 0.5
done
echo "app healthy"

if [[ $SELF_TEST == 1 ]]; then
  # A well-formed key signed with some other secret: the gateway must refuse it.
  if NEXT_PUBLIC_SUPABASE_ANON_KEY="eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.wrong-signature" npm run test:integration; then
    echo "check-auth self-test FAILED: integration suite passed with a wrong anon key" >&2
    exit 1
  fi
  echo; echo "check-auth self-test passed (suite failed with a wrong anon key, as it should)"
  exit 0
fi

step npm run test:integration
echo; echo "check-auth passed"
