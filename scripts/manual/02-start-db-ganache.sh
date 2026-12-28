#!/usr/bin/env bash
# Purpose: Step 2/7 — Verify PostgreSQL connectivity and start Ganache RPC (127.0.0.1:8545).
#          - Default: checks host PostgreSQL on 127.0.0.1:5432 and stops Docker postgres container.
#          - If METADATA_PG_URL contains ":5433/": starts Docker postgres container too.
#          - Starts Ganache container and waits until eth_blockNumber responds.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Default manual workflow uses the Docker PostgreSQL container on 127.0.0.1:5433
METADATA_PG_URL="${METADATA_PG_URL:-postgresql://torus:torus_local@127.0.0.1:5433/torus_metadata}"
# shellcheck source=../local-common.sh
. "$SCRIPT_DIR/../local-common.sh"

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  cat <<EOF
Usage: ./scripts/manual/02-start-db-ganache.sh

Purpose:
  Step 2/7 — Checks PostgreSQL (\$METADATA_PG_URL) and starts Ganache (127.0.0.1:8545).
  Uses Docker PostgreSQL (5433) if METADATA_PG_URL contains ":5433/".
EOF
  exit 0
fi

echo "[2/7] Checking PostgreSQL ($METADATA_PG_URL) & starting Ganache ($GANACHE_URL)..."
if [[ "$METADATA_PG_URL" == *":5433/"* ]]; then
  compose_cmd up -d postgres ganache
  pg_ok=false
  for _ in $(seq 1 30); do
    if compose_cmd exec -T postgres pg_isready -U torus -d torus_metadata >/dev/null 2>&1; then
      pg_ok=true
      break
    fi
    sleep 1
  done
  if [ "$pg_ok" != true ]; then
    echo "ERROR: Docker PostgreSQL container failed pg_isready on port 5433." >&2
    exit 1
  fi
  echo "Docker PostgreSQL ready on 127.0.0.1:5433."
else
  compose_cmd stop postgres >/dev/null 2>&1 || true
  compose_cmd up -d ganache
  if command -v pg_isready >/dev/null 2>&1; then
    if ! pg_isready -d "$METADATA_PG_URL" >/dev/null 2>&1; then
      echo "ERROR: Local PostgreSQL is unreachable at $METADATA_PG_URL." >&2
      exit 1
    fi
  elif ! is_port_listening "$POSTGRES_PORT"; then
    echo "ERROR: Local PostgreSQL port $POSTGRES_PORT is not listening." >&2
    exit 1
  fi
  echo "Local PostgreSQL ready at $METADATA_PG_URL."
fi

blk=""
for _ in $(seq 1 30); do
  blk="$(json_rpc_call "$GANACHE_URL" "eth_blockNumber" "[]" | json_field_py 'data.get("result")' || true)"
  if [ -n "$blk" ]; then
    break
  fi
  sleep 1
done

if [ -z "$blk" ]; then
  echo "ERROR: Ganache failed to respond on $GANACHE_URL." >&2
  exit 1
fi

echo "Ganache RPC ready at $GANACHE_URL (block=$blk)."
echo "Step 2/7 complete! Next: ./scripts/manual/03-deploy-nodelists.sh"

