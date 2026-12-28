#!/usr/bin/env bash
# Purpose: Step 7/7 — Start saral-poc-website Vue dev server on port 3001 in background.
#          Runs scripts/importLocales.js first, logs to .run/saral-poc-website.log,
#          and waits up to 120s for HTTP 200 on http://127.0.0.1:3001/.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../local-common.sh
. "$SCRIPT_DIR/../local-common.sh"

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  cat <<EOF
Usage: ./scripts/manual/07-start-website.sh

Purpose:
  Step 7/7 — Generates locales and starts the Vue wallet dev server at $WEB_URL
  (bound to \${WEB_BIND_HOST:-0.0.0.0}:3001) and waits for HTTP 200.
EOF
  exit 0
fi

mkdir -p "$RUN_DIR"
load_nvm_node

echo "[7/7] Starting saral-poc-website on $WEB_URL..."
stop_pid_file "$RUN_DIR/torus-website.pid" "torus-website"
stop_pid_file "$RUN_DIR/saral-poc-website.pid" "saral-poc-website"
if [ ! -x "$WEB_DIR/node_modules/.bin/vue-cli-service" ]; then
  echo "ERROR: $WEB_DIR/node_modules is missing vue-cli-service. Run 'npm install --legacy-peer-deps' in saral-poc-website." >&2
  exit 1
fi

# Ensure all local tkey packages aliased by vue.config.js and @tkey/tss are built
missing_tkey_dist=()
for tkey_pkg in common-types core service-provider-torus storage-layer-torus web-storage tss; do
  if [ ! -d "$TKEY_DIR/packages/$tkey_pkg/dist" ]; then
    missing_tkey_dist+=("$tkey_pkg")
  fi
done
if [ "${#missing_tkey_dist[@]}" -gt 0 ]; then
  echo "Building local tkey workspace packages (missing dist/: ${missing_tkey_dist[*]})..."
  (load_tss_node && cd "$TKEY_DIR" && npm run build)
fi

(
  cd "$WEB_DIR"
  node ./scripts/importLocales.js >/dev/null 2>&1 || true
  mkdir -p src/plugins/i18n
  fallback_locales=()
  for locale in english german japanese korean mandarin spanish; do
    locale_file="src/plugins/i18n/${locale}.json"
    if [ ! -f "$locale_file" ]; then
      printf '{}\n' >"$locale_file"
      fallback_locales+=("${locale}.json")
    fi
  done
  if [ "${#fallback_locales[@]}" -gt 0 ]; then
    echo "WARN: https://api.tor.us/locales unavailable; created empty {} fallback locale files: ${fallback_locales[*]}"
  fi
  setsid env BROWSER=none HOST="${WEB_BIND_HOST:-0.0.0.0}" VUE_APP_DEV_HOST="${WEB_BIND_HOST:-0.0.0.0}" PORT=3001 ./node_modules/.bin/vue-cli-service serve \
    </dev/null >"$RUN_DIR/saral-poc-website.log" 2>&1 &
  echo $! >"$RUN_DIR/saral-poc-website.pid"
)

web_pid="$(tr -d '[:space:]' < "$RUN_DIR/saral-poc-website.pid")"
web_ok=false
for attempt in $(seq 1 120); do
  if ! is_pid_running "$web_pid"; then
    echo "ERROR: saral-poc-website process exited unexpectedly. Log tail:" >&2
    tail -n 40 "$RUN_DIR/saral-poc-website.log" >&2 || true
    exit 1
  fi
  http_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$WEB_URL/" || true)"
  if [ "$http_code" = "200" ]; then
    web_ok=true
    break
  fi
  if [ $((attempt % 10)) -eq 0 ]; then
    echo "  waiting for webpack dev server (${attempt}s)..."
  fi
  sleep 1
done

if [ "$web_ok" != true ]; then
  echo "ERROR: saral-poc-website did not return HTTP 200 within 120s. Log tail:" >&2
  tail -n 40 "$RUN_DIR/saral-poc-website.log" >&2 || true
  exit 1
fi

lan_ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
echo ""
echo "================================================================="
echo " Saral-poc 3-Cluster UP (Step 7/7 complete)"
echo "================================================================="
echo "  Wallet UI (Local): $WEB_URL"
if [ -n "$lan_ip" ]; then
  echo "  Wallet UI (LAN):   http://$lan_ip:3001"
fi
echo "  Ganache RPC:       $GANACHE_URL"
echo "    Foundation NL:   $EXPECTED_NODELIST (Go 18081..18085 | TSS 19011..19015)"
echo "    Public NL:       $EXPECTED_PUBLIC_NODELIST (Go 18181..18185 | TSS 19111..19115)"
echo "    Private NL:      $EXPECTED_PRIVATE_NODELIST (Go 18281..18285 | TSS 19211..19215)"
echo "  Metadata Service:  $METADATA_URL"
echo "  Status / Logs:     ./scripts/local-status.sh | ./scripts/logs.sh"
echo "  Stop:              ./scripts/local-down.sh"
echo "================================================================="

