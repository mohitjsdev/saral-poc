#!/usr/bin/env bash
# Purpose: Step 6/7 — Start all 15 local TSS nodes (3 clusters x 5 nodes) in background:
#          - Foundation: 19011..19015 (paired with Go 18081..18085)
#          - Public:     19111..19115 (paired with Go 18181..18185)
#          - Private:    19211..19215 (paired with Go 18281..18285)
#          Logs, PIDs, and LevelDB stores live under .run/. Waits for all 15 /healthz checks.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../local-common.sh
. "$SCRIPT_DIR/../local-common.sh"

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  cat <<EOF
Usage: ./scripts/manual/06-start-tss-nodes.sh

Purpose:
  Step 6/7 — Starts all 15 local RSS + DKLS23 TSS nodes (3 clusters x 5)
  and waits until all 15 /healthz endpoints respond OK.
EOF
  exit 0
fi

echo "[6/7] Starting 15 local TSS nodes (3 clusters x 5 nodes: 19011..19015, 19111..19115, 19211..19215)..."
if [ ! -d "$TSS_DIR/node_modules" ]; then
  echo "ERROR: $TSS_DIR/node_modules missing. Run 'cd $TSS_DIR && npm install'." >&2
  exit 1
fi
load_env_defaults "$TSS_DIR/.env"

for cluster in "${CLUSTER_NAMES[@]}"; do
  mkdir -p "$RUN_DIR/tss-nodes/$cluster"
  jbase="$(cluster_jrpc_base "$cluster")"
  tbase="$(cluster_tss_base "$cluster")"
  cfg_prefix="$(cluster_cfg_prefix "$cluster")"
  all_jrpc="$(cluster_all_jrpc_urls "$cluster")"
  for i in 1 2 3 4 5; do
    if [ "$cluster" = "foundation" ]; then
      stop_pid_file "$RUN_DIR/tss-node-${i}.pid" "tss-node-${i}"
    fi
    stop_pid_file "$RUN_DIR/tss-node-${cluster}-${i}.pid" "tss-node-${cluster}-${i}"
    tport=$((tbase + i))
    jurl="http://127.0.0.1:$((jbase + i))/jrpc"
    (
      load_tss_node
      cd "$TSS_DIR"
      setsid env \
        HOST=127.0.0.1 \
        PORT="$tport" \
        CLUSTER_NAME="$cluster" \
        NODE_INDEX="$i" \
        TORUS_CONFIG_PREFIX="$cfg_prefix" \
        TORUS_JRPC_URL="$jurl" \
        ALL_TORUS_JRPC_URLS="$all_jrpc" \
        DATA_DIR="$RUN_DIR/tss-nodes/$cluster" \
        ALLOWED_ORIGINS="${ALLOWED_ORIGINS:-http://127.0.0.1:3001,http://localhost:3001,$WEB_URL}" \
        node --env-file-if-exists=.env src/server.js </dev/null >"$RUN_DIR/tss-node-${cluster}-${i}.log" 2>&1 &
      echo $! >"$RUN_DIR/tss-node-${cluster}-${i}.pid"
    )
  done
done

tss_ok=false
for _ in $(seq 1 50); do
  ready_count=0
  for cluster in "${CLUSTER_NAMES[@]}"; do
    tbase="$(cluster_tss_base "$cluster")"
    for i in 1 2 3 4 5; do
      tport=$((tbase + i))
      if curl -sf --max-time 2 "http://127.0.0.1:${tport}/healthz" >/dev/null 2>&1; then
        ready_count=$((ready_count + 1))
      fi
    done
  done
  if [ "$ready_count" -eq 15 ]; then
    tss_ok=true
    break
  fi
  sleep 0.5
done

if [ "$tss_ok" != true ]; then
  echo "ERROR: Not all 15 tss-nodes became healthy." >&2
  for cluster in "${CLUSTER_NAMES[@]}"; do
    for i in 1 2 3 4 5; do
      tail -n 10 "$RUN_DIR/tss-node-${cluster}-${i}.log" >&2 || true
    done
  done
  exit 1
fi

echo "All 15 TSS nodes healthy (logs: .run/tss-node-<cluster>-1..5.log)."
echo "Step 6/7 complete! Next: ./scripts/manual/07-start-website.sh"

