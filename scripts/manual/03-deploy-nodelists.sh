#!/usr/bin/env bash
# Purpose: Step 3/7 — Verify all 3 NodeList contracts exist on Ganache and deploy them
#          via /torus/localdeploy if any address has missing bytecode.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../local-common.sh
. "$SCRIPT_DIR/../local-common.sh"

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  cat <<EOF
Usage: ./scripts/manual/03-deploy-nodelists.sh

Purpose:
  Step 3/7 — Checks eth_getCode for Foundation, Public, and Private NodeList contracts
  on Ganache ($GANACHE_URL). Runs /torus/localdeploy only if any bytecode is missing.
EOF
  exit 0
fi

echo "[3/7] Verifying/deploying 3 NodeList contracts (foundation, public, private)..."
need_deploy=false
for cluster in "${CLUSTER_NAMES[@]}"; do
  expected_nl="$(cluster_nodelist_addr "$cluster")"
  code="$(json_rpc_call "$GANACHE_URL" "eth_getCode" "[\"$expected_nl\",\"latest\"]" | json_field_py 'data.get("result")' || true)"
  if [ -z "$code" ] || [ "$code" = "0x" ] || [ "$code" = "0x0" ]; then
    need_deploy=true
    echo "  Missing NodeList bytecode for $cluster at $expected_nl"
  else
    echo "  OK: $cluster NodeList active at $expected_nl"
  fi
done

if [ "$need_deploy" = true ]; then
  echo "Deploying / verifying NodeList contracts via /torus/localdeploy..."
  compose_cmd run --rm --no-deps --entrypoint /torus/localdeploy node_one -rpc http://ganache:8545
  for cluster in "${CLUSTER_NAMES[@]}"; do
    expected_nl="$(cluster_nodelist_addr "$cluster")"
    code="$(json_rpc_call "$GANACHE_URL" "eth_getCode" "[\"$expected_nl\",\"latest\"]" | json_field_py 'data.get("result")' || true)"
    if [ -z "$code" ] || [ "$code" = "0x" ] || [ "$code" = "0x0" ]; then
      echo "ERROR: NodeList bytecode missing for $cluster at $expected_nl after localdeploy." >&2
      exit 1
    fi
  done
  echo "All 3 NodeList contracts verified on Ganache."
else
  echo "All 3 NodeList contracts already active."
fi

echo "Step 3/7 complete! Next: ./scripts/manual/04-start-go-nodes.sh"

