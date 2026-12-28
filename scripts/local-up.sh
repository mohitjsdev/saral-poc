#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=local-common.sh
. "$SCRIPT_DIR/local-common.sh"

FORCE_BUILD=false
for arg in "$@"; do
  case "$arg" in
    --build|-b) FORCE_BUILD=true ;;
    -h|--help)
      cat <<EOF
Usage: ./scripts/local-up.sh [--build]

Starts the Saral-poc 3-cluster local wallet stack (Share 1 = Foundation + Public + Private):
  - Ganache CLI (127.0.0.1:8545) + 3 NodeList contracts
  - Foundation cluster: 5 Go nodes (18081..18085) + 5 TSS nodes (19011..19015)
  - Public cluster:     5 Go nodes (18181..18185) + 5 TSS nodes (19111..19115)
  - Private cluster:    5 Go nodes (18281..18285) + 5 TSS nodes (19211..19215)
  - metadata-mock (127.0.0.1:5051)
  - saral-poc-website Vue wallet UI (127.0.0.1:3001)

Options:
  --build, -b    Rebuild saral-node:latest Docker image from local torus-node source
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

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "ERROR: Required command '$1' not found in PATH." >&2
    exit 1
  fi
}

require_cmd docker
require_cmd curl
require_cmd setsid
require_cmd python3

if ! docker compose version >/dev/null 2>&1; then
  echo "ERROR: 'docker compose' (v2) is required." >&2
  exit 1
fi

load_nvm_node
echo "Using Node $(node -v), npm $(npm -v)"

for cluster in "${CLUSTER_NAMES[@]}"; do
  prefix="$(cluster_cfg_prefix "$cluster")"
  expected_nl="$(cluster_nodelist_addr "$cluster")"
  for cfg in "$NODE_DIR"/config/config."$prefix".{1..5}.json; do
    if ! grep -qi "$expected_nl" "$cfg"; then
      echo "ERROR: $cfg does not contain expected NodeList $expected_nl" >&2
      exit 1
    fi
  done
done

for envfile in "$WEB_DIR/.env.development.local" "$WEB_DIR/.env.local"; do
  if [ "$envfile" = "$WEB_DIR/.env.local" ] && [ ! -f "$envfile" ]; then
    continue
  fi
  if [ ! -f "$envfile" ] || ! grep -qi "$EXPECTED_NODELIST" "$envfile" || ! grep -qi "$EXPECTED_PUBLIC_NODELIST" "$envfile" || ! grep -qi "$EXPECTED_PRIVATE_NODELIST" "$envfile"; then
    echo "ERROR: $envfile missing expected 3-cluster NodeList addresses" >&2
    exit 1
  fi
done

check_foreign_port() {
  local port="$1"
  local label="$2"
  local pidfile="${3:-}"
  if is_port_listening "$port"; then
    if [ -n "$pidfile" ] && [ -f "$pidfile" ]; then
      local pid
      pid="$(tr -d '[:space:]' < "$pidfile")"
      if is_pid_running "$pid"; then
        return 0
      fi
    fi
    echo "ERROR: Port 127.0.0.1:$port ($label) is already in use by another process/stack." >&2
    echo "Stop the conflicting service first (or run ./scripts/local-down.sh if stale) and retry." >&2
    exit 1
  fi
}

if [[ "$METADATA_PG_URL" == *":5433/"* ]] && [ -z "$(compose_cmd ps -q postgres 2>/dev/null || true)" ]; then
  check_foreign_port 5433 "Docker PostgreSQL Metadata DB"
fi
if [ -z "$(compose_cmd ps -q ganache 2>/dev/null || true)" ]; then
  check_foreign_port 8545 "Ganache RPC"
fi
for cluster in "${CLUSTER_NAMES[@]}"; do
  jbase="$(cluster_jrpc_base "$cluster")"
  tbase="$(cluster_tss_base "$cluster")"
  read -r -a svc_names <<<"$(cluster_service_names "$cluster")"
  for idx in 0 1 2 3 4; do
    node_num=$((idx + 1))
    jport=$((jbase + node_num))
    tport=$((tbase + node_num))
    if [ -z "$(compose_cmd ps -q "${svc_names[$idx]}" 2>/dev/null || true)" ]; then
      check_foreign_port "$jport" "${svc_names[$idx]} JRPC"
    fi
    pidf="$RUN_DIR/tss-node-${cluster}-${node_num}.pid"
    if [ "$cluster" = "foundation" ] && [ -f "$RUN_DIR/tss-node-${node_num}.pid" ]; then
      pidf="$RUN_DIR/tss-node-${node_num}.pid"
    fi
    check_foreign_port "$tport" "tss-node-${cluster}-${node_num}" "$pidf"
  done
done
check_foreign_port 5051 "metadata-mock" "$RUN_DIR/metadata-mock.pid"
check_foreign_port 3001 "saral-poc-website" "$RUN_DIR/saral-poc-website.pid"

echo "[1/7] Checking saral-node:latest Docker image..."
need_torus_build="$FORCE_BUILD"
if [ "$need_torus_build" != true ]; then
  if ! docker image inspect saral-node:latest >/dev/null 2>&1; then
    need_torus_build=true
  else
    img_ts="$(docker image inspect -f '{{.Created}}' saral-node:latest 2>/dev/null || true)"
    if [ -n "$img_ts" ]; then
      img_epoch="$(python3 -c '
import datetime, sys
s = sys.argv[1].split(".")[0].rstrip("Z")
print(int(datetime.datetime.strptime(s, "%Y-%m-%dT%H:%M:%S").timestamp()))
' "$img_ts" 2>/dev/null || echo 0)"
      latest_src_epoch="$(find "$NODE_DIR" -maxdepth 3 \( -name '*.go' -o -name 'Dockerfile' \) -printf '%T@\n' | sort -nr | head -n1 | cut -d. -f1)"
      if [ "${latest_src_epoch:-0}" -gt "${img_epoch:-0}" ]; then
        echo "torus-node source is newer than cached saral-node:latest; rebuilding image..."
        need_torus_build=true
      fi
    fi
  fi
fi
if [ "$need_torus_build" = true ]; then
  echo "Building saral-node:latest via docker compose build node_one..."
  compose_cmd build node_one
else
  echo "Found up-to-date local image saral-node:latest (pass --build to force rebuild)."
fi

echo "[2/7] Checking PostgreSQL ($METADATA_PG_URL) & starting Ganache (127.0.0.1:8545)..."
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
fi

for _ in $(seq 1 30); do
  blk="$(json_rpc_call "$GANACHE_URL" "eth_blockNumber" "[]" | json_field_py 'data.get("result")' || true)"
  if [ -n "$blk" ]; then
    break
  fi
  sleep 1
done

blk="$(json_rpc_call "$GANACHE_URL" "eth_blockNumber" "[]" | json_field_py 'data.get("result")' || true)"
if [ -z "$blk" ]; then
  echo "ERROR: Ganache failed to respond on $GANACHE_URL." >&2
  exit 1
fi

echo "[3/7] Verifying/deploying 3 NodeList contracts (foundation, public, private)..."
need_deploy=false
for cluster in "${CLUSTER_NAMES[@]}"; do
  expected_nl="$(cluster_nodelist_addr "$cluster")"
  code="$(json_rpc_call "$GANACHE_URL" "eth_getCode" "[\"$expected_nl\",\"latest\"]" | json_field_py 'data.get("result")' || true)"
  if [ -z "$code" ] || [ "$code" = "0x" ] || [ "$code" = "0x0" ]; then
    need_deploy=true
    echo "  Missing NodeList bytecode for $cluster at $expected_nl"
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
  echo "ERROR: 3-cluster Saral Go nodes did not become ready within 180s." >&2
  "$SCRIPT_DIR/local-status.sh" || true
  exit 1
fi
echo "All 3 Saral clusters ready (15/15 Go nodes BFT + DKG active)."

echo "[5/7] Starting PostgreSQL-backed metadata service on $METADATA_URL..."
stop_pid_file "$RUN_DIR/metadata-mock.pid" "metadata-mock"
(
  load_tss_node
  cd "$ROOT_DIR/metadata-server"
  node -c src/server.js
  setsid env HOST=127.0.0.1 PORT=5051 DATABASE_URL="$METADATA_PG_URL" METADATA_REQUIRE_AUTH="${METADATA_REQUIRE_AUTH:-true}" ALLOWED_ORIGINS="${ALLOWED_ORIGINS:-http://127.0.0.1:3001,http://localhost:3001,$WEB_URL}" node --env-file-if-exists=.env src/server.js \
    </dev/null >"$RUN_DIR/metadata-mock.log" 2>&1 &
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

echo "[7/7] Starting saral-poc-website on $WEB_URL..."
stop_pid_file "$RUN_DIR/torus-website.pid" "torus-website"
stop_pid_file "$RUN_DIR/saral-poc-website.pid" "saral-poc-website"
if [ ! -x "$WEB_DIR/node_modules/.bin/vue-cli-service" ]; then
  echo "ERROR: $WEB_DIR/node_modules is missing vue-cli-service. Run 'npm install --legacy-peer-deps' (online once) with Node 26." >&2
  exit 1
fi

(
  cd "$WEB_DIR"
  node ./scripts/importLocales.js >/dev/null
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
echo " Saral-poc 3-Cluster UP (Share 1 = Foundation + Public + Private)"
echo "================================================================="
echo "  Wallet UI (Local): $WEB_URL"
if [ -n "$lan_ip" ]; then
  echo "  Wallet UI (LAN):   http://$lan_ip:3001"
fi
echo "  Local Login:     verifier = test | token = blublu (bypass active)"
echo "  Ganache RPC:     $GANACHE_URL"
echo "    Foundation NL: $EXPECTED_NODELIST (Go 18081..18085 | TSS 19011..19015)"
echo "    Public NL:     $EXPECTED_PUBLIC_NODELIST (Go 18181..18185 | TSS 19111..19115)"
echo "    Private NL:    $EXPECTED_PRIVATE_NODELIST (Go 18281..18285 | TSS 19211..19215)"
echo "  Metadata Mock:   $METADATA_URL (PostgreSQL 127.0.0.1:$POSTGRES_PORT)"
echo "  TSS Node Store:  LevelDB ($RUN_DIR/tss-nodes/<cluster>/node-1..5)"
echo "  Status / Tests:  ./scripts/local-status.sh | ./scripts/test-all.sh"
echo "  Logs / Stop:     ./scripts/logs.sh | ./scripts/local-down.sh"
echo "================================================================="
