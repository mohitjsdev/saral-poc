#!/usr/bin/env bash
# Shared constants and helpers for local Saral-poc (3-cluster torus-node + tss-nodes + torus-website) scripts.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_DIR="$ROOT_DIR/saral-node"
WEB_DIR="$ROOT_DIR/saral-poc-website"
TKEY_DIR="$ROOT_DIR/tkey"
TSS_DIR="$ROOT_DIR/tss-nodes"
RUN_DIR="$ROOT_DIR/.run"

COMPOSE_PROJECT="${TORUS_COMPOSE_PROJECT:-saral-poc}"
EXPECTED_NODELIST="0xC362bCCD24C2D6Cd1b79a800aCbF2cB39EdD8BC8"
EXPECTED_PUBLIC_NODELIST="0x6dD289483c495D35c337508933a31Ccb9ff1CD02"
EXPECTED_PRIVATE_NODELIST="0x9F7579cE6d0d7102A08c67518e3634945E40F098"

GANACHE_URL="http://127.0.0.1:8545"
POSTGRES_PORT="5432"
METADATA_PG_URL="${METADATA_PG_URL:-postgresql://saral:saral_secret@127.0.0.1:${POSTGRES_PORT}/saral-poc}"
METADATA_URL="http://127.0.0.1:5051"
WEB_URL="http://127.0.0.1:3001"

CLUSTER_NAMES=(foundation public private)

NODE_JRPC_PORTS=(18081 18082 18083 18084 18085)
NODE_TM_RPC_PORTS=(26658 26660 26662 26664 26666)
NODE_TSS_PORTS=(19011 19012 19013 19014 19015)

cluster_jrpc_base() {
  case "$1" in
    foundation) echo 18080 ;;
    public) echo 18180 ;;
    private) echo 18280 ;;
    *) return 1 ;;
  esac
}

cluster_tm_base() {
  case "$1" in
    foundation) echo 26658 ;;
    public) echo 26758 ;;
    private) echo 26858 ;;
    *) return 1 ;;
  esac
}

cluster_tss_base() {
  case "$1" in
    foundation) echo 19010 ;;
    public) echo 19110 ;;
    private) echo 19210 ;;
    *) return 1 ;;
  esac
}

cluster_cfg_prefix() {
  case "$1" in
    foundation) echo "local" ;;
    public) echo "cat2" ;;
    private) echo "cat3" ;;
    *) return 1 ;;
  esac
}

cluster_nodelist_addr() {
  case "$1" in
    foundation) echo "$EXPECTED_NODELIST" ;;
    public) echo "$EXPECTED_PUBLIC_NODELIST" ;;
    private) echo "$EXPECTED_PRIVATE_NODELIST" ;;
    *) return 1 ;;
  esac
}

cluster_service_names() {
  case "$1" in
    foundation) echo "node_one node_two node_three node_four node_five" ;;
    public) echo "pub_node_one pub_node_two pub_node_three pub_node_four pub_node_five" ;;
    private) echo "priv_node_one priv_node_two priv_node_three priv_node_four priv_node_five" ;;
    *) return 1 ;;
  esac
}

cluster_all_jrpc_urls() {
  local base
  base="$(cluster_jrpc_base "$1")"
  echo "http://127.0.0.1:$((base + 1))/jrpc,http://127.0.0.1:$((base + 2))/jrpc,http://127.0.0.1:$((base + 3))/jrpc,http://127.0.0.1:$((base + 4))/jrpc,http://127.0.0.1:$((base + 5))/jrpc"
}

compose_cmd() {
  (cd "$NODE_DIR" && docker compose -p "$COMPOSE_PROJECT" "$@")
}

load_nvm_node() {
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if [ -s "$NVM_DIR/nvm.sh" ]; then
    # shellcheck disable=SC1090
    . "$NVM_DIR/nvm.sh"
    if nvm use 26 >/dev/null 2>&1; then
      return 0
    fi
    if nvm use 24 >/dev/null 2>&1; then
      echo "WARN: Node 26 not found; using $(node -v) via nvm." >&2
      return 0
    fi
    if nvm use 22 >/dev/null 2>&1; then
      echo "WARN: Node 26/24 not found; using $(node -v) via nvm." >&2
      return 0
    fi
    if nvm use 20 >/dev/null 2>&1; then
      echo "WARN: Node 26/24/22 not found; using $(node -v) via nvm." >&2
      return 0
    fi
  fi

  if command -v node >/dev/null 2>&1; then
    local ver
    ver="$(node -v)"
    case "$ver" in
      v20.*|v22.*|v24.*|v26.*) return 0 ;;
      *)
        echo "ERROR: saral-poc-website requires Node >=20 (recommended 26), found $ver without nvm fallback." >&2
        return 1
        ;;
    esac
  fi

  echo "ERROR: nvm / Node.js >=20 not found." >&2
  return 1
}

load_tss_node() {
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if [ -s "$NVM_DIR/nvm.sh" ]; then
    # shellcheck disable=SC1090
    . "$NVM_DIR/nvm.sh"
    if nvm use 26 >/dev/null 2>&1 || nvm use 24 >/dev/null 2>&1 || nvm use 22 >/dev/null 2>&1 || nvm use 20 >/dev/null 2>&1; then
      return 0
    fi
  fi
  if command -v node >/dev/null 2>&1; then
    local major
    major="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
    if [ "${major:-0}" -ge 20 ]; then
      return 0
    fi
  fi
  echo "ERROR: Node.js >= 20 (e.g. v26 via nvm) is required for tkey & tss-nodes." >&2
  return 1
}

is_port_listening() {
  local port="$1"
  if command -v python3 >/dev/null 2>&1; then
    python3 -c '
import socket, sys
s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
s.settimeout(0.5)
rc = s.connect_ex(("127.0.0.1", int(sys.argv[1])))
s.close()
sys.exit(0 if rc == 0 else 1)
' "$port"
  else
    (echo >/dev/tcp/127.0.0.1/"$port") >/dev/null 2>&1
  fi
}

json_rpc_call() {
  local url="$1"
  local method="$2"
  local params="${3:-[]}"
  curl -sS --max-time 3 -X POST "$url" \
    -H "Content-Type: application/json" \
    -d "{\"jsonrpc\":\"2.0\",\"method\":\"$method\",\"params\":$params,\"id\":1}" 2>/dev/null || true
}

json_field_py() {
  local expr="$1"
  python3 -c "
import json, sys
try:
    data = json.load(sys.stdin)
    val = $expr
    if val is None:
        sys.exit(1)
    print(val)
except Exception:
    sys.exit(1)
" 2>/dev/null || true
}

is_pid_running() {
  local pid="$1"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

stop_pid_file() {
  local pidfile="$1"
  local label="$2"
  if [ ! -f "$pidfile" ]; then
    return 0
  fi

  local pid
  pid="$(tr -d '[:space:]' < "$pidfile")"
  if is_pid_running "$pid"; then
    echo "Stopping $label (PID/PGID $pid)..."
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    local i=0
    while is_pid_running "$pid" && [ "$i" -lt 15 ]; do
      sleep 0.5
      i=$((i + 1))
    done
    if is_pid_running "$pid"; then
      echo "Force-killing $label (PID/PGID $pid)..."
      kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
    fi
  fi
  rm -f "$pidfile"
}

load_env_defaults() {
  local env_file="$1"
  [ -f "$env_file" ] || return 0
  local line key val
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    case "$line" in
      ''|'#'*) continue ;;
    esac
    [[ "$line" == *=* ]] || continue
    key="${line%%=*}"
    val="${line#*=}"
    key="$(printf '%s' "$key" | tr -d '[:space:]')"
    [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    if [ -z "${!key+x}" ]; then
      if [[ "$val" == \"*\" && "$val" == *\" ]] || [[ "$val" == \'*\' && "$val" == *\' ]]; then
        val="${val:1:${#val}-2}"
      fi
      export "$key=$val"
    fi
  done < "$env_file"
}
