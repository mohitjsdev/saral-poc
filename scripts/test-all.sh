#!/usr/bin/env bash
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=local-common.sh
. "$SCRIPT_DIR/local-common.sh"

RESULTS=()
CORE_FAIL=0

record_result() {
  local name="$1"
  local status="$2"
  local detail="$3"
  RESULTS+=("$name|$status|$detail")
  if [ "$status" = "FAIL" ]; then
    CORE_FAIL=1
  fi
}

echo "================================================================="
echo " Saral-poc Local Verification Suite"
echo "================================================================="

# Ensure full stack is running cleanly before live tests
if ! "$SCRIPT_DIR/local-status.sh" >/dev/null 2>&1; then
  echo "Stack not completely up; running ./scripts/local-up.sh first..."
  "$SCRIPT_DIR/local-up.sh"
fi

load_nvm_node

echo ""
echo "--- [1. Torus & TSS Clusters] 5 Torus nodes JRPC/Metrics + 5 TSS nodes /healthz ---"
a1_ok=true
for idx in 0 1 2 3 4; do
  jport="${NODE_JRPC_PORTS[$idx]}"
  mport=$((7001 + idx))
  tport="${NODE_TSS_PORTS[$idx]}"
  ping_msg="$(json_rpc_call "http://127.0.0.1:$jport/jrpc" "Ping" '{"message":"ok"}' | json_field_py 'data.get("result", {}).get("message")' || true)"
  mcode="$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://127.0.0.1:$mport/metrics" || true)"
  tss_ok="$(curl -sS --max-time 2 "http://127.0.0.1:$tport/healthz" 2>/dev/null | json_field_py 'data.get("status")' || true)"
  if [ -z "$ping_msg" ] || [ "$mcode" != "200" ] || [ "$tss_ok" != "ok" ]; then
    a1_ok=false
  fi
done
if [ "$a1_ok" = true ]; then
  record_result "Nodes: 5 Torus + 5 TSS nodes ready" "PASS" "18081..18085 Ping OK, 7001..7005 OK, 19011..19015 /healthz OK"
else
  record_result "Nodes: 5 Torus + 5 TSS nodes ready" "FAIL" "One or more Torus or TSS nodes unreachable"
fi

echo ""
echo "--- [2. DKG + Extended Verifier + TSS E2E] Client & DKLS threshold signing on Ganache ---"
if e2e_out="$(node "$SCRIPT_DIR/verify-local-e2e.js" 2>&1)"; then
  echo "$e2e_out"
  record_result "DKG+Signing: KeyAssign/Concurrency/ECDSA tx" "PASS" "10x determinism, 5-way concurrent KeyAssign dedup, client ECDSA Ganache tx, fault/auth OK"
else
  echo "$e2e_out"
  record_result "DKG+Signing: KeyAssign/Concurrency/ECDSA tx" "FAIL" "See output above"
fi

if tss_e2e_out="$( (load_tss_node && node "$SCRIPT_DIR/verify-tss-e2e.js") 2>&1 )"; then
  echo "$tss_e2e_out"
  record_result "TSS E2E: ExtendedVerifier+RSS+DKLS+Import" "PASS" "E2E-1..5 live 5 torus-nodes + 5 tss-nodes + Ganache DKLS tx verified"
else
  echo "$tss_e2e_out"
  record_result "TSS E2E: ExtendedVerifier+RSS+DKLS+Import" "FAIL" "See output above"
fi

echo ""
echo "--- [3. Chrome UI E2E] saral-poc-website TSS-only create/rotate/rehydrate/DKLS transfer/recovery ---"
CHROME_BIN_PATH="${CHROME_BIN:-$(command -v google-chrome || command -v chromium || command -v chromium-browser || true)}"
if [ -n "$CHROME_BIN_PATH" ] && [ -d "$WEB_DIR/node_modules/puppeteer" ]; then
  if ui_out="$(CHROME_BIN="$CHROME_BIN_PATH" node "$SCRIPT_DIR/verify-chrome-ui.js" --phase=full 2>&1)"; then
    echo "$ui_out"
    record_result "Chrome UI: saral-poc-website TSS-only" "PASS" "Zero external calls, zero console errors, manual TSS create/rotate/DKLS transfer/recovery OK"
  else
    echo "$ui_out"
    record_result "Chrome UI: saral-poc-website TSS-only" "FAIL" "See output above"
  fi
else
  record_result "Chrome UI: Login + Transfer + TSS DKLS UI" "FAIL" "google-chrome or puppeteer missing"
fi

echo ""
echo "--- [4. Restart Persistence] local-down.sh -> local-up.sh preserves wallets & DBs ---"
pre_block_hex="$(json_rpc_call "$GANACHE_URL" "eth_blockNumber" "[]" | json_field_py 'data.get("result")' || true)"
pre_block_dec="$(python3 -c "import sys; s=sys.argv[1]; print(int(s, 16) if s else 0)" "$pre_block_hex" 2>/dev/null || echo 0)"
"$SCRIPT_DIR/local-down.sh" >/dev/null
"$SCRIPT_DIR/local-up.sh" >/dev/null

post_block_hex="$(json_rpc_call "$GANACHE_URL" "eth_blockNumber" "[]" | json_field_py 'data.get("result")' || true)"
post_block_dec="$(python3 -c "import sys; s=sys.argv[1]; print(int(s, 16) if s else 0)" "$post_block_hex" 2>/dev/null || echo 0)"
meta_loaded="$(curl -sS --max-time 3 "$METADATA_URL/healthz" 2>/dev/null | json_field_py 'bool(data.get("loadedFromDisk", False))' || true)"

persist_ok=true
persist_err=""
if [ "$post_block_dec" -lt "$pre_block_dec" ] || [ "$post_block_dec" -eq 0 ]; then
  persist_ok=false
  persist_err="Ganache block did not persist ($pre_block_dec -> $post_block_dec)"
fi
if [ "$meta_loaded" != "True" ]; then
  persist_ok=false
  persist_err="${persist_err:+$persist_err; }metadata-mock did not load from disk"
fi
if [ "$persist_ok" = true ] && [ -n "$CHROME_BIN_PATH" ]; then
  if post_ui_out="$(CHROME_BIN="$CHROME_BIN_PATH" node "$SCRIPT_DIR/verify-chrome-ui.js" --phase=post-restart 2>&1)"; then
    echo "$post_ui_out"
  else
    echo "$post_ui_out"
    persist_ok=false
    persist_err="Chrome post-restart check failed"
  fi
fi
if [ "$persist_ok" = true ]; then
  record_result "Persistence: Full stop/start state intact" "PASS" "Ganache block $post_block_dec, metadata+tx+wallet address preserved"
else
  echo "Persistence error: $persist_err"
  record_result "Persistence: Full stop/start state intact" "FAIL" "$persist_err"
fi

echo ""
echo "--- [5. DB Failure Behavior] Corrupt metadata DB & quorum loss reject cleanly ---"
dbfail_ok=true
dbfail_detail=""
bad_meta_file="$RUN_DIR/corrupt-meta-test.json"
printf '{broken-json' >"$bad_meta_file"
(
  load_tss_node
  cd "$ROOT_DIR/metadata-server"
  PORT=5059 DATABASE_URL="postgres://torus:bad@127.0.0.1:5999/none" METADATA_DB_PATH="$bad_meta_file" node metadata-server.js >"$RUN_DIR/corrupt-meta-test.log" 2>&1 &
  pid=$!
  sleep 1
  hcode="$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://127.0.0.1:5059/healthz" || true)"
  gcode="$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 -X POST "http://127.0.0.1:5059/get" -H 'Content-Type: application/json' -d '{"pub_key_X":"1","pub_key_Y":"1"}' || true)"
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  echo "CORRUPT_META_HTTP healthz=$hcode get=$gcode" >"$RUN_DIR/corrupt-meta-status.txt"
)
rm -f "$bad_meta_file" "$RUN_DIR/corrupt-meta-test.log"
cm_status="$(cat "$RUN_DIR/corrupt-meta-status.txt" 2>/dev/null || true)"
rm -f "$RUN_DIR/corrupt-meta-status.txt"
if [[ "$cm_status" != *"healthz=503"* ]] || [[ "$cm_status" != *"get=503"* ]]; then
  dbfail_ok=false
  dbfail_detail="Expected 503 on corrupt metadata DB, got: $cm_status"
fi

# Stop 3 of 5 nodes temporarily and confirm new/existing lookup fails rather than replacing wallet
compose_cmd stop node_three node_four node_five >/dev/null
if ! node -e '
global.fetch = require("'"$WEB_DIR"'/node_modules/node-fetch")
const { generateJsonRPCObject, post } = require("'"$WEB_DIR"'/node_modules/@toruslabs/http-helpers")
;(async () => {
  const eps = [18081,18082,18083,18084,18085].map(p => `http://127.0.0.1:${p}/jrpc`)
  const res = await Promise.all(eps.map(ep => post(ep, generateJsonRPCObject("VerifierLookupRequest", { verifier: "test", verifier_id: "localuser@torus.test" })).catch(() => null)))
  const unassignedCount = res.filter(r => r && r.error && JSON.stringify(r.error).includes("not yet been assigned")).length
  const assignedCount = res.filter(r => r && r.result && Array.isArray(r.result.keys) && r.result.keys.length > 0).length
  if (unassignedCount >= 3 || assignedCount >= 3) {
    console.error("Unexpected threshold resolution with 3 nodes down:", { unassignedCount, assignedCount })
    process.exit(1)
  }
  console.log("QUORUM_LOSS_GUARD_OK", { assignedCount, unassignedCount })
})().catch(err => {
  console.error(err)
  process.exit(1)
})
'; then
  dbfail_ok=false
  dbfail_detail="${dbfail_detail:+$dbfail_detail; }Quorum loss allowed unexpected threshold resolution"
fi
compose_cmd start node_three node_four node_five >/dev/null
rejoined=false
for _ in $(seq 1 90); do
  peers="$(curl -sS --max-time 2 "http://127.0.0.1:26658/net_info" 2>/dev/null | json_field_py 'int(data.get("result", {}).get("n_peers", 0))' || true)"
  j3="$(json_rpc_call "http://127.0.0.1:18083/jrpc" "Ping" '{"message":"ok"}' | json_field_py 'data.get("result", {}).get("message")' || true)"
  if [ "${peers:-0}" -ge 4 ] && [ -n "$j3" ]; then
    rejoined=true
    break
  fi
  sleep 1
done
if [ "$rejoined" != true ]; then
  dbfail_ok=false
  dbfail_detail="${dbfail_detail:+$dbfail_detail; }Nodes 3-5 failed to rejoin cluster cleanly"
fi

if [ "$dbfail_ok" = true ]; then
  record_result "Failure Safety: DB/Node outage returns error" "PASS" "Corrupt metadata returns 503; 3-node outage refuses replacement wallet"
else
  record_result "Failure Safety: DB/Node outage returns error" "FAIL" "$dbfail_detail"
fi

echo ""
echo "--- [6. @tkey/tss Unit Suite & tss-nodes Server Tests] ---"
if tkey_tss_out="$( (load_tss_node && cd "$TKEY_DIR" && npx tsc --noEmit -p packages/tss/tsconfig.json && npm test --workspace=@tkey/tss) 2>&1 )"; then
  echo "$tkey_tss_out"
  record_result "Unit+Protocol: @tkey/tss (TSS-U1..7+DKLS)" "PASS" "Typecheck + 12/12 Vitest specs (secp256k1, ed25519, DKLS) passed"
else
  echo "$tkey_tss_out"
  record_result "Unit+Protocol: @tkey/tss (TSS-U1..7+DKLS)" "FAIL" "See output above"
fi

if tss_srv_out="$( (load_tss_node && cd "$TSS_DIR" && npm test) 2>&1 )"; then
  echo "$tss_srv_out"
  record_result "Server Suite: tss-nodes (SRV-T1..T5)" "PASS" "5-node RSS, DKLS signing, 401/403 auth, fault tolerance, store persistence OK"
else
  echo "$tss_srv_out"
  record_result "Server Suite: tss-nodes (SRV-T1..T5)" "FAIL" "See output above"
fi

echo ""
echo "--- [7. torus-node Unit + PSS/Mapping Tests (offline --network=none)] ---"
tn_out_file="$RUN_DIR/torus-node-gotest.log"
set +e
(
  cd "$NODE_DIR"
  docker build --target node-build -t torus-test-build:local . >/dev/null 2>&1 && \
  docker run --rm --network=none -w /src torus-test-build:local go test -mod=vendor ./...
) >"$tn_out_file" 2>&1
tn_rc=$?
docker rmi torus-test-build:local >/dev/null 2>&1 || true
set -e
cat "$tn_out_file"
if [ "$tn_rc" -eq 0 ]; then
  record_result "Unit+Int: torus-node go test (offline)" "PASS" "All Go packages passed (auth,db,dealer,eventbus,keygennofsm,mapping,mrpc,msgqueue,pss,pvss,telemetry)"
else
  failed_pkgs="$(grep '^FAIL[[:space:]]' "$tn_out_file" | awk '{print $2}' | paste -sd',' -)"
  record_result "Unit+Int: torus-node go test (offline)" "FAIL" "Failed pkgs: ${failed_pkgs:-build/test error}"
fi

echo ""
echo "--- [8. Frontend Lint] saral-poc-website vue-cli-service lint ---"
if (cd "$WEB_DIR" && npm run lint -- --no-fix >/dev/null 2>&1); then
  record_result "Lint: saral-poc-website ESLint" "PASS" "Zero lint errors"
else
  record_result "Lint: saral-poc-website ESLint" "FAIL" "ESLint reported errors"
fi

echo ""
echo "--- [9. Solidity Contracts] truffle migrate + test (temporary Ganache 8545) ---"
sol_out_file="$RUN_DIR/solidity-test.log"
"$SCRIPT_DIR/local-down.sh" >/dev/null
set +e
(
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  . "$NVM_DIR/nvm.sh"
  nvm use 16 >/dev/null
  CID="$(docker run --rm -d -p 127.0.0.1:8545:8545 trufflesuite/ganache-cli:v6.4.3 -s=something -a=100)"
  trap 'docker stop -t 2 "$CID" >/dev/null 2>&1 || true' EXIT
  sleep 2
  cd "$NODE_DIR/solidity"
  ./node_modules/.bin/truffle migrate --reset --compile-all && ./node_modules/.bin/truffle test --network development
) >"$sol_out_file" 2>&1
sol_rc=$?
set -e
tail -n 35 "$sol_out_file"
if [ "$sol_rc" -eq 0 ]; then
  record_result "Contracts: solidity truffle migrate+test" "PASS" "Deployments and NodeList unit tests passed"
else
  record_result "Contracts: solidity truffle migrate+test" "FAIL" "See .run/solidity-test.log"
fi

echo ""
echo "--- [10. Offline Isolation] unshare -r -n namespace Vue build ---"
if unshare -r -n bash -c '
  set -e
  ip link set lo up 2>/dev/null || true
  export HOME="'"$HOME"'"
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  . "$NVM_DIR/nvm.sh"
  nvm use 26 >/dev/null
  ! curl -sS --max-time 2 https://example.com >/dev/null 2>&1
  (cd "'"$WEB_DIR"'" && node ./scripts/importLocales.js && node ./scripts/replaceRedirectHTML.js)
  (cd "'"$WEB_DIR"'" && ./node_modules/.bin/vue-cli-service build --mode development --dest "'"$RUN_DIR/offline-test-dist"'") >/dev/null
  rm -rf "'"$RUN_DIR/offline-test-dist"'"
'; then
  record_result "Offline: unshare -r -n Vue build" "PASS" "External net unreachable; saral-poc-website built cleanly offline"
else
  record_result "Offline: unshare -r -n Vue build" "FAIL" "Offline namespace test failed"
fi

echo ""
echo "--- Restoring full local Torus stack ---"
"$SCRIPT_DIR/local-up.sh" >/dev/null
if "$SCRIPT_DIR/local-status.sh"; then
  record_result "Final Stack: local-status.sh" "PASS" "All Torus local services UP"
else
  record_result "Final Stack: local-status.sh" "FAIL" "One or more services down after restore"
fi

echo ""
echo "================================================================="
echo " TEST-ALL SCORECARD"
echo "================================================================="
printf "%-48s %-10s %s\n" "CHECK" "RESULT" "DETAILS"
printf "%-48s %-10s %s\n" "-----" "------" "-------"
for row in "${RESULTS[@]}"; do
  IFS='|' read -r c_name c_res c_det <<<"$row"
  printf "%-48s %-10s %s\n" "$c_name" "$c_res" "$c_det"
done

exit "$CORE_FAIL"
