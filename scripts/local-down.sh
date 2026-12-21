#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=local-common.sh
. "$SCRIPT_DIR/local-common.sh"

DOWN_ARGS=()
for arg in "$@"; do
  case "$arg" in
    -v|--volumes) DOWN_ARGS+=("-v") ;;
    -h|--help)
      cat <<EOF
Usage: ./scripts/local-down.sh [-v|--volumes]

Stops all local Torus 3-cluster stack services cleanly while preserving persistent state by default:
  - saral-poc-website (127.0.0.1:3001)
  - metadata-mock (127.0.0.1:5051)
  - 15 local TSS nodes (foundation 19011..19015, public 19111..19115, private 19211..19215)
  - Docker Compose 15 torus-node containers + Ganache

Options:
  -v, --volumes    Remove named Docker volumes (destructive reset of Ganache + DKG stores)
EOF
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg (use --help)" >&2
      exit 1
      ;;
  esac
done

mkdir -p "$RUN_DIR"

stop_pid_file "$RUN_DIR/saral-poc-website.pid" "saral-poc-website"
stop_pid_file "$RUN_DIR/torus-website.pid" "torus-website"
for i in 1 2 3 4 5; do
  stop_pid_file "$RUN_DIR/tss-node-${i}.pid" "tss-node-${i}"
  for cluster in "${CLUSTER_NAMES[@]}"; do
    stop_pid_file "$RUN_DIR/tss-node-${cluster}-${i}.pid" "tss-node-${cluster}-${i}"
  done
done
stop_pid_file "$RUN_DIR/metadata-mock.pid" "metadata-mock"

echo "Stopping Docker Compose project '$COMPOSE_PROJECT'..."
compose_cmd down --remove-orphans "${DOWN_ARGS[@]}"

echo "Stopped local Torus 3-cluster stack cleanly."
