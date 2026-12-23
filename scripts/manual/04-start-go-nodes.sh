#!/usr/bin/env bash
# Purpose: Step 4/7 — Start all 15 Go DKG node containers (3 clusters x 5 nodes)
#          with --force-recreate and wait up to 180s for JRPC Ping (5/5),
#          Tendermint peers (>=4), and DKG ShareCount (>=5) on every cluster.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../local-common.sh
. "$SCRIPT_DIR/../local-common.sh"

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  cat <<EOF
Usage: ./scripts/manual/04-start-go-nodes.sh

Purpose:
  Step 4/7 — Starts all 15 saral-node Go DKG containers (foundation, public, private)
  and waits until all 3 clusters report jrpc=5/5, tm>=4, and dkg>=5.
EOF
  exit 0
fi

echo "[4/7] Starting 15 torus-node containers (3 clusters x 5 nodes) & waiting for BFT + DKG..."
ALL_GO_SERVICES=()
for cluster in "${CLUSTER_NAMES[@]}"; do
  read -r -a svc_names <<<"$(cluster_service_names "$cluster")"
  ALL_GO_SERVICES+=("${svc_names[@]}")
done
compose_cmd up -d --force-recreate -V "${ALL_GO_SERVICES[@]}"

ready=false
for attempt in $(seq 1 180); do
  clusters_ok=0
  status_summary=""
  for cluster in "${CLUSTER_NAMES[@]}"; do
    jbase="$(cluster_jrpc_base "$cluster")"
    tmbase="$(cluster_tm_base "$cluster")"
    jrpc_ok=0
    for i in 1 2 3 4 5; do
      port=$((jbase + i))
      msg="$(json_rpc_call "http://127.0.0.1:$port/jrpc" "Ping" '{"message":"ok"}' | json_field_py 'data.get("result", {}).get("message")' || true)"
      if [ -n "$msg" ]; then
        jrpc_ok=$((jrpc_ok + 1))
      fi
    done
    n_peers="$(curl -sS --max-time 2 "http://127.0.0.1:$tmbase/net_info" 2>/dev/null | json_field_py 'int(data.get("result", {}).get("n_peers", 0))' || true)"
    n_peers="${n_peers:-0}"
    share_count="$(json_rpc_call "http://127.0.0.1:$((jbase + 1))/debug" "ShareCount" '{}' | json_field_py 'int(data.get("result", {}).get("count", 0))' || true)"
    share_count="${share_count:-0}"
    if [ "$jrpc_ok" -eq 5 ] && [ "$n_peers" -ge 4 ] && [ "$share_count" -ge 5 ]; then
      clusters_ok=$((clusters_ok + 1))
    fi
    status_summary="${status_summary} ${cluster}(jrpc=${jrpc_ok}/5,tm=${n_peers}/4,dkg=${share_count}/5)"
  done

  if [ "$clusters_ok" -eq 3 ]; then
    ready=true
    break
  fi

  if [ $((attempt % 5)) -eq 0 ]; then
    echo "  waiting (${attempt}s):${status_summary}"
  fi
  sleep 1
done

if [ "$ready" != true ]; then
  echo "ERROR: 3-cluster Torus Go nodes did not become ready within 180s." >&2
  "$SCRIPT_DIR/../local-status.sh" || true
  exit 1
fi

echo "All 3 Torus clusters ready (15/15 Go nodes BFT + DKG active)."
echo "Step 4/7 complete! Next: ./scripts/manual/05-start-metadata.sh"

