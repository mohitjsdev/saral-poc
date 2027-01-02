#!/usr/bin/env bash
# Purpose: Step 5/7 — Start the PostgreSQL-backed metadata server on 127.0.0.1:5051.
#          Syntax-checks src/server.js, restarts cleanly using .run/metadata-mock.pid,
#          logs to .run/metadata-mock.log, and waits for /healthz.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Default manual workflow connects to the Docker PostgreSQL container on 127.0.0.1:5433
METADATA_PG_URL="${METADATA_PG_URL:-postgresql://torus:torus_local@127.0.0.1:5433/torus_metadata}"
# shellcheck source=../local-common.sh
. "$SCRIPT_DIR/../local-common.sh"

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  cat <<EOF
Usage: ./scripts/manual/05-start-metadata.sh

Purpose:
  Step 5/7 — Starts metadata-server/src/server.js on $METADATA_URL
  backed by PostgreSQL (\$METADATA_PG_URL) and verifies /healthz.
EOF
  exit 0
fi

mkdir -p "$RUN_DIR"
echo "[5/7] Starting PostgreSQL-backed metadata service on $METADATA_URL..."
stop_pid_file "$RUN_DIR/metadata-mock.pid" "metadata-mock"
(
  load_tss_node
  cd "$ROOT_DIR/metadata-server"
  node -c src/server.js
  if [ -f .env ]; then
    setsid env DATABASE_URL="${METADATA_PG_URL}" node --env-file-if-exists=.env src/server.js \
      </dev/null >"$RUN_DIR/metadata-mock.log" 2>&1 &
  else
    setsid env HOST=127.0.0.1 PORT=5051 DATABASE_URL="$METADATA_PG_URL" METADATA_REQUIRE_AUTH="${METADATA_REQUIRE_AUTH:-true}" ALLOWED_ORIGINS="${ALLOWED_ORIGINS:-http://127.0.0.1:3001,http://localhost:3001,$WEB_URL}" node src/server.js \
      </dev/null >"$RUN_DIR/metadata-mock.log" 2>&1 &
  fi
  echo $! >"$RUN_DIR/metadata-mock.pid"
)

mock_ok=false
for _ in $(seq 1 30); do
  if curl -sf --max-time 2 "$METADATA_URL/healthz" >/dev/null 2>&1; then
    mock_ok=true
    break
  fi
  sleep 0.5
done

if [ "$mock_ok" != true ]; then
  echo "ERROR: metadata-mock failed to start. Log tail:" >&2
  tail -n 30 "$RUN_DIR/metadata-mock.log" >&2 || true
  exit 1
fi

echo "Metadata service ready at $METADATA_URL/healthz (log: .run/metadata-mock.log)."
echo "Step 5/7 complete! Next: ./scripts/manual/06-start-tss-nodes.sh"

