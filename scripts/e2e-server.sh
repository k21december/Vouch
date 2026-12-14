#!/usr/bin/env bash
# Playwright's webServer command: local stack up, production build, next start on :3100.
# Playwright starts this before globalSetup, so the stack has to come up here.
set -euo pipefail
cd "$(dirname "$0")/.."
bash scripts/local-stack.sh up
set -a; source .env.e2e; set +a
# No key: every AI call must take its deterministic fallback, which the specs assert.
unset ANTHROPIC_API_KEY AI_MODEL
npx next build
exec node_modules/.bin/next start -p 3100
