#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=local-common.sh
. "$SCRIPT_DIR/local-common.sh"

CONFIRMED=false

usage() {
  cat <<'EOF'
Usage: ./scripts/reset.sh [-y|--yes]

Destructively wipes ALL local persisted runtime state:
  - Docker volumes (Ganache chain DB + 3-cluster torus-node LevelDB/Tendermint stores)
  - Local metadata, TSS node stores & tx history (.run/metadata-store.json, .run/tss-nodes/, .run/local-transactions.json)
  - Runtime logs, profiles, test state, & PID files (.run/*.log, .run/*.pid, .run/*e2e-state.json)

Requires --yes or interactive confirmation typing "RESET".
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    -y|--yes) CONFIRMED=true ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
  shift
done

if [ "$CONFIRMED" != true ]; then
  if [ ! -t 0 ]; then
    echo "ERROR: Refusing destructive reset in non-interactive mode without --yes." >&2
    exit 1
  fi
  echo "WARNING: This permanently deletes Ganache blockchain state, 3-cluster Saral DKG shares, metadata, and tx history."
  printf 'Type RESET to continue: '
  read -r reply
  if [ "$reply" != "RESET" ]; then
    echo "Aborted: confirmation did not match 'RESET'."
    exit 1
  fi
fi

echo "Stopping all local services and removing Docker volumes..."
"$SCRIPT_DIR/local-down.sh" -v

for proj in "$COMPOSE_PROJECT" "saral-node" "torus-node"; do
  (cd "$NODE_DIR" && docker compose -p "$proj" down -v --remove-orphans >/dev/null 2>&1 || true)
  for vol in \
    "${proj}_torus_metadata_pg_data" \
    "${proj}_saral_ganache_data" \
    "${proj}_saral_node1_data" "${proj}_saral_node2_data" "${proj}_saral_node3_data" "${proj}_saral_node4_data" "${proj}_saral_node5_data" \
    "${proj}_saral_pub_node1_data" "${proj}_saral_pub_node2_data" "${proj}_saral_pub_node3_data" "${proj}_saral_pub_node4_data" "${proj}_saral_pub_node5_data" \
    "${proj}_saral_priv_node1_data" "${proj}_saral_priv_node2_data" "${proj}_saral_priv_node3_data" "${proj}_saral_priv_node4_data" "${proj}_saral_priv_node5_data"; do
    docker volume rm -f "$vol" >/dev/null 2>&1 || true
  done
done

rm -rf \
  "$RUN_DIR/metadata-store.json" \
  "$RUN_DIR/local-transactions.json" \
  "$RUN_DIR/local-contacts.json" \
  "$RUN_DIR/chrome-e2e-state.json" \
  "$RUN_DIR/tss-e2e-state.json" \
  "$RUN_DIR/chrome-tss-profile" \
  "$RUN_DIR/tss-nodes" \
  "$RUN_DIR"/*.pid \
  "$RUN_DIR"/*.log

mkdir -p "$RUN_DIR" "$RUN_DIR/tss-nodes/foundation" "$RUN_DIR/tss-nodes/public" "$RUN_DIR/tss-nodes/private"
echo "Clean slate ready. Run ./scripts/local-up.sh to initialize a fresh 3-cluster Saral stack."
