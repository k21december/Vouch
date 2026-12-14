#!/usr/bin/env bash
# Phase 3 gate: check-auth, actionlint, then every Playwright journey twice on
# both projects, then a 390x844 screenshot for every listed page.
#   check-e2e.sh              run everything; always tears down stack and app
#   check-e2e.sh --self-test  prove the gate fails: a spec expecting missing
#                             text, a page 600px wide at 390px, a broken image
#                             and a missing screenshot must each fail
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export PATH="$HOME/tools:$PATH"   # actionlint + shellcheck (README "E2E tests")
APP_PORT=3100
TMP=""

PROJECTS=(mobile desktop)
SCREENS=(landing login signup forgot onboarding)
for role in candidate referrer; do
  for page in discover matches chat profile settings; do SCREENS+=("$role-$page"); done
done

cleanup() {
  local rc=$? pid
  pid=$(cat .tools/run/app.pid 2>/dev/null || true)
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 50); do kill -0 "$pid" 2>/dev/null || break; sleep 0.2; done
    kill -KILL -- "-$pid" 2>/dev/null || true
  fi
  rm -f .tools/run/app.pid
  [[ -n "$TMP" ]] && rm -rf "$TMP"
  bash scripts/local-stack.sh down >/dev/null 2>&1 || true
  exit $rc
}
trap cleanup EXIT

step() { echo; echo "== $*"; "$@"; }

# check_screens DIR: every project x page has a non-empty PNG in DIR.
check_screens() {
  local dir=$1 missing=() p s
  for p in "${PROJECTS[@]}"; do
    for s in "${SCREENS[@]}"; do [[ -s "$dir/$p-$s.png" ]] || missing+=("$p-$s.png"); done
  done
  if ((${#missing[@]})); then echo "missing screenshots in $dir: ${missing[*]}" >&2; return 1; fi
  echo "screenshots: ${#PROJECTS[@]} projects x ${#SCREENS[@]} pages present in $dir"
}

self_test() {
  mkdir -p .tools
  # Inside the repo so the spec resolves @playwright/test from node_modules.
  TMP=$(mktemp -d "$ROOT/.tools/e2e-selftest.XXXXXX")
  cat >"$TMP/playwright.config.ts" <<CONF
import { defineConfig } from "@playwright/test";
export default defineConfig({
    testDir: ".",
    retries: 0,
    reporter: [["list"], ["json", { outputFile: "$TMP/report.json" }]],
    outputDir: "$TMP/results",
    use: { browserName: "chromium", viewport: { width: 390, height: 844 } },
});
CONF
  cat >"$TMP/gate.spec.ts" <<SPEC
import { test, expect } from "@playwright/test";
import { expectNoBrokenImages, expectNoHorizontalScroll } from "$ROOT/e2e/layout-checks";

test("control: a page that fits", async ({ page }) => {
    await page.setContent("<p>hello</p>");
    await expect(page.getByText("hello")).toBeVisible();
    await expectNoHorizontalScroll(page, "control");
    await expectNoBrokenImages(page, "control");
});
test("broken: expects text that is not on the page", async ({ page }) => {
    await page.setContent("<p>hello</p>");
    await expect(page.getByText("text that is not on the page")).toBeVisible({ timeout: 1000 });
});
test("broken: 600px element at 390px", async ({ page }) => {
    await page.setContent('<div style="width:600px;height:20px;background:red"></div>');
    await expectNoHorizontalScroll(page, "overflow");
});
test("broken: image that does not load", async ({ page }) => {
    await page.setContent('<img src="data:image/png;base64,AAAA" alt="">');
    await page.waitForFunction(() => document.images[0].complete);
    await expectNoBrokenImages(page, "broken image");
});
SPEC
  echo "== playwright on the deliberately failing spec (failures below are expected)"
  if npx playwright test -c "$TMP/playwright.config.ts"; then
    echo "check-e2e self-test FAILED: playwright exited 0 on a failing spec" >&2; exit 1
  fi
  # Exit code alone could come from a config error; check each test's outcome.
  node -e '
    const r = require(process.argv[1]);
    const got = {};
    const walk = (s) => { (s.suites || []).forEach(walk); (s.specs || []).forEach((sp) => (got[sp.title] = sp.tests[0].results[0].status)); };
    r.suites.forEach(walk);
    const want = { "control: a page that fits": "passed" };
    for (const t of Object.keys(got)) if (t.startsWith("broken:")) want[t] = "failed";
    const bad = Object.keys(want).length !== 4 || Object.entries(want).some(([t, s]) => got[t] !== s);
    console.log("outcomes:", JSON.stringify(got));
    if (bad) { console.error("check-e2e self-test FAILED: unexpected outcomes"); process.exit(1); }
  ' "$TMP/report.json"

  mkdir -p "$TMP/no-screens"
  if check_screens "$TMP/no-screens" 2>/dev/null; then
    echo "check-e2e self-test FAILED: screenshot check passed on an empty dir" >&2; exit 1
  fi
  echo; echo "check-e2e self-test passed (missing text, overflow, broken image and missing screenshots all fail)"
}

if [[ "${1:-}" == "--self-test" ]]; then self_test; exit 0; fi

# A server already on :3100 would be reused by Playwright and the gate would test an old build.
if curl -fs -o /dev/null "http://localhost:$APP_PORT/"; then
  echo "something is already serving :$APP_PORT; stop it so the gate tests a fresh build" >&2; exit 1
fi

step bash scripts/check-auth.sh
step actionlint
rm -rf test-results/screens
step npx playwright test --project=mobile --project=desktop --grep-invert @live --repeat-each=2
check_screens test-results/screens
echo; echo "check-e2e passed"
