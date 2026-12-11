#!/usr/bin/env bash
# Integration tests: the production dashboard build served by the real backend on one origin
# (self-host mode), driven by Playwright. Resets the dev stack's database (compose project `oxarium`).
#
#   dashboard/scripts/integration.sh            # build, reset, test
#   SKIP_BUILD=1 dashboard/scripts/integration.sh
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
backend="$here/../backend"
override="$here/e2e-integration/compose.selfhost.yaml"

[[ -f "$backend/.env" ]] || "$backend/scripts/dev-env.sh"
[[ "${SKIP_BUILD:-}" == 1 ]] || (cd "$here" && npm run build)

compose() { (cd "$backend" && docker compose -p oxarium -f compose.yaml -f "$override" "$@"); }
compose down -v >/dev/null 2>&1 || true
compose up -d --build --wait >/dev/null

SETUP_TOKEN=$(grep -E '^SETUP_TOKEN=' "$backend/.env" | cut -d= -f2-)
[[ -n "$SETUP_TOKEN" ]] || { echo "SETUP_TOKEN missing in backend/.env" >&2; exit 1; }
export SETUP_TOKEN DASHBOARD_URL=http://localhost:8480
cd "$here" && npx playwright test -c playwright.integration.config.ts
