#!/usr/bin/env bash
# Integration tests: the production dashboard build served by the real backend on one origin
# (self-host mode), driven by Playwright.
#
# Runs in its own compose project (`oxarium-dash`, API on 127.0.0.1:8680) with its own image tag
# and a fresh database each time, and removes it afterwards. The development stack (compose
# project `oxarium`, ports 8480/8490/5480) is never touched, and neither is the int stack of
# ../node (`oxarium-int`, ports 8580/8590/5580).
#
#   scripts/integration.sh                       # build, start, test, remove
#   scripts/integration.sh -g servers            # arguments go to Playwright
#   WALK=1 scripts/integration.sh                # every screen and its main actions instead
#                                                # (e2e-integration/screens.walk.ts), with
#                                                # sign-in, billing and the ledger turned on
#   FAILURES=1 scripts/integration.sh            # the failure states of the main screens instead
#                                                # (e2e-integration/failures.real.ts): it stops
#                                                # and starts this stack's own Postgres
#   SKIP_BUILD=1 scripts/integration.sh
#   SKIP_IMAGE=1 scripts/integration.sh          # the backend image of the last run, not rebuilt
#   BACKEND_DIR=../backend-worktree scripts/integration.sh   # another checkout of the backend
#   KEEP=1 scripts/integration.sh                # leave the stack running to look at it
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
backend=$(cd "${BACKEND_DIR:-$here/../backend}" && pwd)
override="$here/e2e-integration/compose.selfhost.yaml"

export COMPOSE_PROJECT_NAME=${COMPOSE_PROJECT_NAME:-oxarium-dash}
export OXARIUM_API_PORT=${OXARIUM_API_PORT:-8680}
export OXARIUM_AGENT_PORT=${OXARIUM_AGENT_PORT:-8690}
export OXARIUM_POSTGRES_PORT=${OXARIUM_POSTGRES_PORT:-5680}
if [[ "$COMPOSE_PROJECT_NAME" == oxarium ]]; then
	echo "refusing to reset the development stack (compose project oxarium)" >&2
	exit 1
fi
origin="http://localhost:$OXARIUM_API_PORT"

# Secrets for this run only; nothing is read from or written to the backend's .env.
rand() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
export POSTGRES_PASSWORD=$(rand) POSTGRES_OWNER_PASSWORD=$(rand) POSTGRES_APP_PASSWORD=$(rand)
export ENCRYPTION_KEY=$(head -c 32 /dev/urandom | base64 | tr -d '\n') ENCRYPTION_KEY_ID=k1
export SETUP_TOKEN=$(rand) COOKIE_SECURE=false
export ALLOWED_ORIGINS="$origin,http://127.0.0.1:$OXARIUM_API_PORT" PUBLIC_DASHBOARD_URL="$origin"
export AGENT_PUBLIC_URL="https://localhost:$OXARIUM_AGENT_PORT"
# Compute and databases on, so their screens talk to the real endpoints (no node runs here).
export APPS_DOMAIN=${APPS_DOMAIN:-apps.dash.test}
export HTTP_ROUTER_IMAGE=${HTTP_ROUTER_IMAGE:-registry.invalid/oxarium/http-router:dev}
export POSTGRES_IMAGE=${POSTGRES_IMAGE:-registry.invalid/oxarium/postgres:dev}
export ROUTER_IMAGE=${ROUTER_IMAGE:-registry.invalid/oxarium/db-router:dev}
export BACKUP_S3_ENDPOINT=${BACKUP_S3_ENDPOINT:-http://s3.invalid:8333} BACKUP_S3_BUCKET=oxarium-backups
export BACKUP_S3_ACCESS_KEY_ID=dash-dev BACKUP_S3_SECRET_ACCESS_KEY=dash-dev-secret-key
export DASHBOARD_BUILD="$here/build"

[[ "${SKIP_BUILD:-}" == 1 ]] || (cd "$here" && PUBLIC_API_URL= npm run build)

# An empty env file: the backend checkout's own .env (the development stack's) is not used.
envfile=$(mktemp)
overrides=(-f "$override")
if [[ "${WALK:-}" == 1 || "${FAILURES:-}" == 1 ]]; then
	overrides+=(-f "$here/e2e-integration/compose.pillars.yaml")
	export WALK FAILURES
fi
compose() {
	(cd "$backend" && docker compose --env-file "$envfile" -f compose.yaml "${overrides[@]}" "$@")
}
cleanup() {
	[[ "${KEEP:-}" == 1 ]] || compose down -v >/dev/null 2>&1 || true
	rm -f "$envfile"
}
trap cleanup EXIT
compose down -v >/dev/null 2>&1 || true
if [[ "${SKIP_IMAGE:-}" == 1 ]]; then
	compose up -d --no-build --wait >/dev/null
else
	compose up -d --build --wait >/dev/null
fi

export DASHBOARD_URL="$origin"
cd "$here" && npx playwright test -c playwright.integration.config.ts "$@"
