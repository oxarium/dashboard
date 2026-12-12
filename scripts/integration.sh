#!/usr/bin/env bash
# Integration tests: the production dashboard build served by the real backend on one origin
# (self-host mode), driven by Playwright.
#
#   STACK=int dashboard/scripts/integration.sh  # the fleet integration stack of ../node (compose
#                                               # project `oxarium-int`, http://localhost:8580): real
#                                               # nodes, DB router, registry and S3, so the database
#                                               # scenario runs. Touches nothing of the dev stack.
#   dashboard/scripts/integration.sh            # the dev stack (compose project `oxarium`): RESETS
#                                               # ITS DATABASE, so it asks for RESET_DEV_STACK=1.
#   SKIP_BUILD=1 ...                            # reuse build/ (and, with STACK=int, the stack's images)
#   KEEP_STACK=1 STACK=int ...                  # leave the integration stack running
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
backend="$here/../backend"
override="$here/e2e-integration/compose.selfhost.yaml"

[[ "${SKIP_BUILD:-}" == 1 ]] || (cd "$here" && npm run build)

if [[ "${STACK:-}" == int ]]; then
  stack="$here/../node/dev/int-stack.sh"
  [[ -x "$stack" ]] || { echo "STACK=int needs ../node (dev/int-stack.sh)" >&2; exit 1; }
  cleanup() { [[ "${KEEP_STACK:-0}" == 1 ]] || "$stack" down >/dev/null 2>&1 || true; }
  trap cleanup EXIT
  export INT_COMPOSE_EXTRA="$here/e2e-integration/compose.int.yaml" DASHBOARD_BUILD="$here/build"
  # Start without first-run setup: the tests do it in the browser, then join the nodes.
  NO_SETUP=1 "$stack" up
  SETUP_TOKEN=$(grep -E '^SETUP_TOKEN=' "$here/../node/dev/.integration/stack.env" | cut -d= -f2-)
  export SETUP_TOKEN DASHBOARD_URL=http://localhost:8580 INT_STACK="$stack"
  cd "$here" && npx playwright test -c playwright.integration.config.ts
  exit
fi

[[ "${RESET_DEV_STACK:-}" == 1 ]] || {
  echo "this mode deletes the database of the dev stack (compose project oxarium)." >&2
  echo "Use STACK=int, or set RESET_DEV_STACK=1 if that is really what you want." >&2
  exit 1
}
[[ -f "$backend/.env" ]] || "$backend/scripts/dev-env.sh"

compose() { (cd "$backend" && docker compose -p oxarium -f compose.yaml -f "$override" "$@"); }
compose down -v >/dev/null 2>&1 || true
compose up -d --build --wait >/dev/null

SETUP_TOKEN=$(grep -E '^SETUP_TOKEN=' "$backend/.env" | cut -d= -f2-)
[[ -n "$SETUP_TOKEN" ]] || { echo "SETUP_TOKEN missing in backend/.env" >&2; exit 1; }
export SETUP_TOKEN DASHBOARD_URL=http://localhost:8480
cd "$here" && npx playwright test -c playwright.integration.config.ts
