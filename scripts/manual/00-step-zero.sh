#!/usr/bin/env bash
# Purpose: Step 0 (Zero-Step) pre-flight setup and checks for Saral-poc local stack.
#          Does NOT start any server or Docker container.
#          - Creates .run/tss-nodes/{foundation,public,private} directories
#          - Verifies required CLI tools (docker, docker compose v2, curl, setsid, python3)
#          - Checks Node.js / npm availability (recommends Node >=24.22.0 / 26)
#          - Installs missing node_modules for all 4 JS packages and builds missing tkey dist/ outputs
#            (pass --no-install to check without installing/building)
#          - Verifies all 15 Go node config files contain expected NodeList addresses
#          - Verifies saral-poc-website/.env.development.local (and .env.local if present)
#          - Checks required local ports are not occupied by conflicting processes
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Default manual workflow uses the Docker PostgreSQL container on 127.0.0.1:5433
METADATA_PG_URL="${METADATA_PG_URL:-postgresql://torus:torus_local@127.0.0.1:5433/torus_metadata}"
# shellcheck source=../local-common.sh
. "$SCRIPT_DIR/../local-common.sh"

INSTALL_DEPS=true
while [ $# -gt 0 ]; do
  case "$1" in
    --no-install)
      INSTALL_DEPS=false
      ;;
    -h|--help)
      cat <<EOF
Usage: ./scripts/manual/00-step-zero.sh [--no-install]

Purpose:
  Runs all Step 0 (pre-flight) checks required before Steps 1/7..7/7.
  Automatically installs missing node_modules (tkey -> tss-nodes -> metadata-server ->
  saral-poc-website --legacy-peer-deps) and builds missing tkey package dist/ bundles.
  Pass --no-install for check-only mode. Starts no services; reports all PASS/WARN/FAIL items.
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $1 (use --help for usage)" >&2
      exit 1
      ;;
  esac
  shift
done

FAIL_COUNT=0
PASS_COUNT=0
WARN_COUNT=0

pass() {
  PASS_COUNT=$((PASS_COUNT + 1))
  echo "  [PASS] $1"
}

warn() {
  WARN_COUNT=$((WARN_COUNT + 1))
  echo "  [WARN] $1"
}

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  echo "  [FAIL] $1"
}

echo "================================================================="
echo " Step 0/7: Pre-flight Setup & Checks (starts no services)"
echo " Repo root: $ROOT_DIR"
echo " Compose project: $COMPOSE_PROJECT"
echo "================================================================="

echo ""
echo "[0.1] Checking required CLI tools & Node.js..."
for cmd in docker curl setsid python3; do
  if command -v "$cmd" >/dev/null 2>&1; then
    pass "Found '$cmd'"
  else
    fail "Missing required command '$cmd' in PATH"
  fi
done

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  pass "Docker Compose v2 available ($(docker compose version --short 2>/dev/null || echo 'ok'))"
else
  fail "'docker compose' (v2) is required"
fi

NODE_AVAILABLE=false
if load_nvm_node; then
  NODE_AVAILABLE=true
  node_ver="$(node -v)"
  npm_ver="$(npm -v)"
  pass "Node $node_ver, npm $npm_ver"
  node_ok="$(python3 -c '
import sys
parts = sys.argv[1].lstrip("v").split(".")
major, minor = int(parts[0]), int(parts[1])
print("ok" if (major > 24 or (major == 24 and minor >= 22)) else "old")
' "$node_ver" 2>/dev/null || echo "old")"
  if [ "$node_ok" != "ok" ]; then
    warn "saral-poc-website/package.json specifies Node >=24.22.0 (found $node_ver)"
  fi
else
  fail "Node.js >=20 (recommended >=24.22.0 / 26) not found"
fi

echo ""
echo "[0.2] Creating runtime directories (.run/)..."
if mkdir -p "$RUN_DIR/tss-nodes/foundation" "$RUN_DIR/tss-nodes/public" "$RUN_DIR/tss-nodes/private"; then
  pass "Ready: $RUN_DIR/tss-nodes/{foundation,public,private}"
else
  fail "Could not create $RUN_DIR/tss-nodes/{foundation,public,private}"
fi

echo ""
echo "[0.3] Checking / installing dependencies (node_modules) & tkey dist/ builds..."
REQUIRED_TKEY_PKGS=(common-types core service-provider-torus storage-layer-torus web-storage tss)

ensure_npm_install() {
  local pkg_dir="$1"
  local extra_flag="${2:-}"
  local name
  name="$(basename "$pkg_dir")"

  if [ -d "$pkg_dir/node_modules" ] && { [ "$name" != "saral-poc-website" ] || [ -x "$pkg_dir/node_modules/.bin/vue-cli-service" ]; }; then
    pass "$name/node_modules present"
    return 0
  fi

  if [ "$INSTALL_DEPS" != true ]; then
    fail "$name/node_modules missing (run npm install${extra_flag:+ $extra_flag} in $pkg_dir)"
    return 1
  fi
  if [ "$NODE_AVAILABLE" != true ]; then
    fail "$name/node_modules missing (cannot auto-install without Node.js)"
    return 1
  fi

  echo "  [INFO] Installing dependencies in $name (npm install${extra_flag:+ $extra_flag})..."
  if [ -n "$extra_flag" ]; then
    if (cd "$pkg_dir" && npm install "$extra_flag"); then
      pass "$name dependencies installed"
      return 0
    fi
  else
    if (cd "$pkg_dir" && npm install); then
      pass "$name dependencies installed"
      return 0
    fi
  fi
  fail "Failed to install dependencies in $name (run: cd $pkg_dir && npm install${extra_flag:+ $extra_flag})"
  return 1
}

# 1. Install and build tkey first (saral-poc-website depends on file:../tkey/packages/tss)
ensure_npm_install "$TKEY_DIR" || true

missing_tkey_dist=()
for tkey_pkg in "${REQUIRED_TKEY_PKGS[@]}"; do
  if [ ! -d "$TKEY_DIR/packages/$tkey_pkg/dist" ]; then
    missing_tkey_dist+=("$tkey_pkg")
  fi
done
if [ "${#missing_tkey_dist[@]}" -eq 0 ]; then
  pass "All required tkey package dist/ builds present (${REQUIRED_TKEY_PKGS[*]})"
elif [ "$INSTALL_DEPS" = true ] && [ "$NODE_AVAILABLE" = true ] && [ -d "$TKEY_DIR/node_modules" ]; then
  echo "  [INFO] Building missing tkey dist/ packages: ${missing_tkey_dist[*]} (cd tkey && npm run build)..."
  if (cd "$TKEY_DIR" && npm run build); then
    still_missing=()
    for tkey_pkg in "${REQUIRED_TKEY_PKGS[@]}"; do
      if [ ! -d "$TKEY_DIR/packages/$tkey_pkg/dist" ]; then
        still_missing+=("$tkey_pkg")
      fi
    done
    if [ "${#still_missing[@]}" -eq 0 ]; then
      pass "Built all required tkey package dist/ outputs (${REQUIRED_TKEY_PKGS[*]})"
    else
      fail "tkey build completed, still missing dist/: ${still_missing[*]}"
    fi
  else
    fail "tkey build failed (run: cd $TKEY_DIR && npm run build)"
  fi
else
  fail "Missing tkey dist/ builds: ${missing_tkey_dist[*]} (run: cd $TKEY_DIR && npm run build)"
fi

# 2. Install remaining JS packages
ensure_npm_install "$TSS_DIR" || true
ensure_npm_install "$ROOT_DIR/metadata-server" || true
ensure_npm_install "$WEB_DIR" "--legacy-peer-deps" || true

if [ -x "$WEB_DIR/node_modules/.bin/vue-cli-service" ]; then
  pass "saral-poc-website vue-cli-service executable present"
else
  fail "Missing $WEB_DIR/node_modules/.bin/vue-cli-service (run npm install --legacy-peer-deps in saral-poc-website)"
fi

missing_locales=()
for locale in english german japanese korean mandarin spanish; do
  if [ ! -f "$WEB_DIR/src/plugins/i18n/${locale}.json" ]; then
    missing_locales+=("${locale}.json")
  fi
done
if [ "${#missing_locales[@]}" -eq 0 ]; then
  pass "saral-poc-website/src/plugins/i18n locale JSON files present (6/6)"
else
  warn "Missing frontend locale files: ${missing_locales[*]} (needs internet for https://api.tor.us/locales via importLocales.js, or copy from backup)"
fi

echo ""
echo "[0.4] Checking 15 Go node config files & NodeList addresses..."
for cluster in "${CLUSTER_NAMES[@]}"; do
  prefix="$(cluster_cfg_prefix "$cluster")"
  expected_nl="$(cluster_nodelist_addr "$cluster")"
  missing_cfg=0
  bad_nl=0
  for i in 1 2 3 4 5; do
    cfg="$NODE_DIR/config/config.${prefix}.${i}.json"
    if [ ! -f "$cfg" ]; then
      missing_cfg=$((missing_cfg + 1))
    elif ! grep -qi "$expected_nl" "$cfg"; then
      bad_nl=$((bad_nl + 1))
    fi
  done
  if [ "$missing_cfg" -eq 0 ] && [ "$bad_nl" -eq 0 ]; then
    pass "$cluster (config.${prefix}.1..5.json) all contain NodeList $expected_nl"
  else
    fail "$cluster (config.${prefix}.1..5.json): missing=$missing_cfg, wrong_nodelist=$bad_nl (expected $expected_nl)"
  fi
done

echo ""
echo "[0.5] Checking frontend env files (.env.development.local / .env.local)..."
for envfile in "$WEB_DIR/.env.development.local" "$WEB_DIR/.env.local"; do
  if [ "$envfile" = "$WEB_DIR/.env.local" ] && [ ! -f "$envfile" ]; then
    continue
  fi
  label="$(basename "$envfile")"
  if [ ! -f "$envfile" ]; then
    fail "$label missing (copy from saral-poc-website/.env.development.example)"
  elif grep -qi "$EXPECTED_NODELIST" "$envfile" \
    && grep -qi "$EXPECTED_PUBLIC_NODELIST" "$envfile" \
    && grep -qi "$EXPECTED_PRIVATE_NODELIST" "$envfile"; then
    pass "$label contains all 3 NodeList addresses"
  else
    fail "$label is missing one or more expected 3-cluster NodeList addresses"
  fi
done

echo ""
echo "[0.6] Checking required ports are free (or owned by this stack)..."
check_port() {
  local port="$1"
  local label="$2"
  local pidfile="${3:-}"
  if is_port_listening "$port"; then
    if [ -n "$pidfile" ] && [ -f "$pidfile" ]; then
      local pid
      pid="$(tr -d '[:space:]' < "$pidfile")"
      if is_pid_running "$pid"; then
        pass "Port $port ($label) already running under PID $pid"
        return 0
      fi
    fi
    fail "Port 127.0.0.1:$port ($label) is already in use by another process"
  else
    pass "Port $port ($label) is free"
  fi
}

port_check_failed_before="$FAIL_COUNT"
if [[ "$METADATA_PG_URL" == *":5433/"* ]] && [ -z "$(compose_cmd ps -q postgres 2>/dev/null || true)" ]; then
  check_port 5433 "Docker PostgreSQL"
fi
if [ -z "$(compose_cmd ps -q ganache 2>/dev/null || true)" ]; then
  check_port 8545 "Ganache RPC"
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
      check_port "$jport" "${svc_names[$idx]} JRPC"
    fi
    pidf="$RUN_DIR/tss-node-${cluster}-${node_num}.pid"
    if [ "$cluster" = "foundation" ] && [ -f "$RUN_DIR/tss-node-${node_num}.pid" ]; then
      pidf="$RUN_DIR/tss-node-${node_num}.pid"
    fi
    check_port "$tport" "tss-node-${cluster}-${node_num}" "$pidf"
  done
done
check_port 5051 "metadata-mock" "$RUN_DIR/metadata-mock.pid"
check_port 3001 "saral-poc-website" "$RUN_DIR/saral-poc-website.pid"
if [ "$FAIL_COUNT" -eq "$port_check_failed_before" ]; then
  echo "  All checked ports are free or owned by this stack."
fi

echo ""
echo "================================================================="
echo " Step 0 Summary: PASS=$PASS_COUNT | WARN=$WARN_COUNT | FAIL=$FAIL_COUNT"
echo "================================================================="
if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "Fix the [FAIL] items above before running ./scripts/manual/01-build-image.sh" >&2
  exit 1
fi
echo "Step 0 passed! Next: ./scripts/manual/01-build-image.sh"

