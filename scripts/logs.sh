#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=local-common.sh
. "$SCRIPT_DIR/local-common.sh"

FOLLOW=false
TAIL_LINES=80
TARGET="all"

usage() {
  cat <<'EOF'
Usage: ./scripts/logs.sh [target] [-f|--follow] [-n <lines>]

Targets:
  all         Recent tails from all local components (default)
  postgres    PostgreSQL metadata container logs
  ganache     Ganache container logs
  nodes       All 15 torus-node containers
  foundation  Foundation Go nodes (node_one..five)
  public      Public Go nodes (pub_node_one..five)
  private     Private Go nodes (priv_node_one..five)
  node1..5    Foundation torus-node container (node1 .. node5)
  tss         All 15 local TSS nodes (.run/tss-node-<cluster>-1..5.log)
  tss1..5     Foundation TSS node log (.run/tss-node-foundation-N.log)
  metadata    metadata-mock log (.run/metadata-mock.log)
  web|website Frontend dev server log (.run/torus-website.log)
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    -f|--follow) FOLLOW=true ;;
    -n)
      shift
      TAIL_LINES="${1:-80}"
      ;;
    --lines=*) TAIL_LINES="${1#*=}" ;;
    -h|--help)
      usage
      exit 0
      ;;
    *) TARGET="$1" ;;
  esac
  shift
done

print_file_tail() {
  local label="$1"
  local file="$2"
  echo "=== $label ($file) ==="
  if [ -f "$file" ]; then
    tail -n "$TAIL_LINES" "$file"
  else
    echo "(log file not present yet)"
  fi
}

case "$TARGET" in
  postgres)
    if [ "$FOLLOW" = true ]; then compose_cmd logs -f --tail="$TAIL_LINES" postgres; else compose_cmd logs --tail="$TAIL_LINES" postgres; fi ;;
  ganache)
    if [ "$FOLLOW" = true ]; then compose_cmd logs -f --tail="$TAIL_LINES" ganache; else compose_cmd logs --tail="$TAIL_LINES" ganache; fi ;;
  foundation)
    if [ "$FOLLOW" = true ]; then compose_cmd logs -f --tail="$TAIL_LINES" node_one node_two node_three node_four node_five; else compose_cmd logs --tail="$TAIL_LINES" node_one node_two node_three node_four node_five; fi ;;
  public)
    if [ "$FOLLOW" = true ]; then compose_cmd logs -f --tail="$TAIL_LINES" pub_node_one pub_node_two pub_node_three pub_node_four pub_node_five; else compose_cmd logs --tail="$TAIL_LINES" pub_node_one pub_node_two pub_node_three pub_node_four pub_node_five; fi ;;
  private)
    if [ "$FOLLOW" = true ]; then compose_cmd logs -f --tail="$TAIL_LINES" priv_node_one priv_node_two priv_node_three priv_node_four priv_node_five; else compose_cmd logs --tail="$TAIL_LINES" priv_node_one priv_node_two priv_node_three priv_node_four priv_node_five; fi ;;
  nodes)
    svcs=(node_one node_two node_three node_four node_five pub_node_one pub_node_two pub_node_three pub_node_four pub_node_five priv_node_one priv_node_two priv_node_three priv_node_four priv_node_five)
    if [ "$FOLLOW" = true ]; then compose_cmd logs -f --tail="$TAIL_LINES" "${svcs[@]}"; else compose_cmd logs --tail="$TAIL_LINES" "${svcs[@]}"; fi ;;
  node1|node_one)
    if [ "$FOLLOW" = true ]; then compose_cmd logs -f --tail="$TAIL_LINES" node_one; else compose_cmd logs --tail="$TAIL_LINES" node_one; fi ;;
  node2|node_two)
    if [ "$FOLLOW" = true ]; then compose_cmd logs -f --tail="$TAIL_LINES" node_two; else compose_cmd logs --tail="$TAIL_LINES" node_two; fi ;;
  node3|node_three)
    if [ "$FOLLOW" = true ]; then compose_cmd logs -f --tail="$TAIL_LINES" node_three; else compose_cmd logs --tail="$TAIL_LINES" node_three; fi ;;
  node4|node_four)
    if [ "$FOLLOW" = true ]; then compose_cmd logs -f --tail="$TAIL_LINES" node_four; else compose_cmd logs --tail="$TAIL_LINES" node_four; fi ;;
  node5|node_five)
    if [ "$FOLLOW" = true ]; then compose_cmd logs -f --tail="$TAIL_LINES" node_five; else compose_cmd logs --tail="$TAIL_LINES" node_five; fi ;;
  metadata)
    if [ "$FOLLOW" = true ]; then tail -n "$TAIL_LINES" -f "$RUN_DIR/metadata-mock.log"; else print_file_tail "metadata-mock" "$RUN_DIR/metadata-mock.log"; fi ;;
  tss)
    if [ "$FOLLOW" = true ]; then
      tail -n "$TAIL_LINES" -f "$RUN_DIR"/tss-node-*.log
    else
      for cluster in "${CLUSTER_NAMES[@]}"; do
        for i in 1 2 3 4 5; do
          print_file_tail "tss-node-$cluster-$i" "$RUN_DIR/tss-node-$cluster-$i.log"
        done
      done
    fi
    ;;
  tss1|tss2|tss3|tss4|tss5)
    tss_idx="${TARGET#tss}"
    if [ "$FOLLOW" = true ]; then tail -n "$TAIL_LINES" -f "$RUN_DIR/tss-node-foundation-$tss_idx.log"; else print_file_tail "tss-node-foundation-$tss_idx" "$RUN_DIR/tss-node-foundation-$tss_idx.log"; fi ;;
  web|website)
    if [ "$FOLLOW" = true ]; then tail -n "$TAIL_LINES" -f "$RUN_DIR/saral-poc-website.log"; else print_file_tail "saral-poc-website" "$RUN_DIR/saral-poc-website.log"; fi ;;
  all)
    if [ "$FOLLOW" = true ]; then
      echo "Following host process logs (.run/*.log); run './scripts/logs.sh nodes -f' for Docker node logs."
      tail -n "$TAIL_LINES" -f "$RUN_DIR/metadata-mock.log" "$RUN_DIR"/tss-node-*.log "$RUN_DIR/saral-poc-website.log"
    else
      compose_cmd logs --tail="$TAIL_LINES" ganache node_one node_two node_three node_four node_five || true
      print_file_tail "metadata-mock" "$RUN_DIR/metadata-mock.log"
      for cluster in "${CLUSTER_NAMES[@]}"; do
        for i in 1 2 3 4 5; do
          print_file_tail "tss-node-$cluster-$i" "$RUN_DIR/tss-node-$cluster-$i.log"
        done
      done
      print_file_tail "saral-poc-website" "$RUN_DIR/saral-poc-website.log"
    fi ;;
  *)
    echo "Unknown log target: $TARGET" >&2
    usage >&2
    exit 1
    ;;
esac
