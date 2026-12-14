#!/usr/bin/env bash
# Playwright tests that need the data plane (end-user sign-in through the edge), against a running
# int stack of ../node started with sign-in:
#
#   (cd ../node && INT_APPS=1 INT_SIGNIN=1 dev/int-stack.sh up)
#   scripts/int-stack-e2e.sh
#   (cd ../node && dev/int-stack.sh down)
#
# WALK=1 scripts/int-stack-e2e.sh walks the dashboard itself on a stack that serves its build
# (see e2e-int-stack/compose.dashboard.yaml; add INT_BILLING=1 to the stack).
#
# Nothing is started or removed here. NODE_DIR=<checkout of node> for another checkout.
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
node=$(cd "${NODE_DIR:-$here/../node}" && pwd)
state="$node/dev/.integration"
envfile="$state/stack.env"
value() { grep -E "^$1=" "$envfile" | cut -d= -f2-; }
[[ -f "$envfile" && -f "$state/admin.json" ]] || { echo "no int stack: run INT_APPS=1 INT_SIGNIN=1 dev/int-stack.sh up in $node" >&2; exit 1; }
[[ -n "$(value INT_AUTH_DOMAIN)" ]] || { echo "the int stack has no sign-in: start it with INT_APPS=1 INT_SIGNIN=1" >&2; exit 1; }
project=${OXARIUM_INT_PROJECT:-oxarium-int}
edge=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$project-edge-1")
export INT_NODE_DIR="$node"
export INT_API="http://127.0.0.1:${INT_API_PORT:-8580}" INT_CREDS="$state/admin.json"
export AUTH_DOMAIN="$(value INT_AUTH_DOMAIN)" AUTH_ADDRESS="$edge:443"
export MAIL_URL="http://127.0.0.1:$(value INT_MAIL_PORT)/mail"
cd "$here" && npx playwright test -c playwright.int-stack.config.ts "$@"
