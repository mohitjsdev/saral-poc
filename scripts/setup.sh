#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=local-common.sh
. "$SCRIPT_DIR/local-common.sh"

REBUILD_DOCKER=false
OFFLINE_ONLY=false

usage() {
  cat <<'EOF'
Usage: ./scripts/setup.sh [--rebuild-docker] [--offline]

Prepares and builds all local Torus components without modifying persisted runtime data:
  1. Verifies local prerequisites (Docker, Docker Compose, Node.js, curl, python3)
  2. Ensures local torus:latest and trufflesuite/ganache-cli:v6.4.3 Docker images exist
  3. Runs torus-website offline pre-build asset/locale generation
  4. Ensures torus-node/solidity NodeList contract artifacts are compiled
  5. Creates .run/ directory for local runtime state
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --rebuild-docker) REBUILD_DOCKER=true ;;
    --offline) OFFLINE_ONLY=true ;;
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

echo "=== [1/5] Checking local toolchain ==="
for cmd in docker curl python3; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Missing required tool: $cmd" >&2
    exit 1
  fi
done
if ! docker compose version >/dev/null 2>&1; then
  echo "ERROR: Docker Compose v2 ('docker compose') is required." >&2
  exit 1
fi
load_nvm_node
echo "Node.js: $(node -v), npm: $(npm -v)"

echo "=== [2/5] Checking / building local Docker images ==="
if ! docker image inspect trufflesuite/ganache-cli:v6.4.3 >/dev/null 2>&1; then
  if [ "$OFFLINE_ONLY" = true ]; then
    echo "ERROR: trufflesuite/ganache-cli:v6.4.3 image not cached locally (--offline set)." >&2
    exit 1
  fi
  echo "Pulling trufflesuite/ganache-cli:v6.4.3..."
  docker pull trufflesuite/ganache-cli:v6.4.3
fi

need_torus_build=false
if [ "$REBUILD_DOCKER" = true ]; then
  need_torus_build=true
elif ! docker image inspect torus:latest >/dev/null 2>&1; then
  need_torus_build=true
else
  img_ts="$(docker image inspect -f '{{.Created}}' torus:latest 2>/dev/null || true)"
  if [ -n "$img_ts" ]; then
    img_epoch="$(python3 -c '
import datetime, sys
s = sys.argv[1].split(".")[0].rstrip("Z")
print(int(datetime.datetime.strptime(s, "%Y-%m-%dT%H:%M:%S").timestamp()))
' "$img_ts" 2>/dev/null || echo 0)"
    latest_src_epoch="$(find "$NODE_DIR" -maxdepth 3 \( -name '*.go' -o -name 'Dockerfile' \) -printf '%T@\n' | sort -nr | head -n1 | cut -d. -f1)"
    if [ "${latest_src_epoch:-0}" -gt "${img_epoch:-0}" ]; then
      echo "torus-node source is newer than cached torus:latest; rebuilding image..."
      need_torus_build=true
    fi
  fi
fi

if [ "$need_torus_build" = true ]; then
  compose_cmd build node_one
fi
echo "Docker images ready: torus:latest, trufflesuite/ganache-cli:v6.4.3"

echo "=== [3/5] Building @tkey/tss browser bundle & preparing torus-website ==="
(
  load_tss_node
  if [ -d "$TKEY_DIR/node_modules" ] && [ -d "$TKEY_DIR/packages/tss" ]; then
    (
      cd "$TKEY_DIR"
      npm run build --workspace=@tkey/tss >/dev/null
      npm run build:browser --workspace=@tkey/tss >/dev/null
    )
    mkdir -p "$WEB_DIR/public/js"
    cp "$TKEY_DIR/packages/tss/dist-browser/tkey-tss.umd.js" "$WEB_DIR/public/js/tkey-tss.umd.js"
  fi
  if [ ! -d "$TSS_DIR/node_modules" ]; then
    echo "ERROR: $TSS_DIR/node_modules missing. Run npm install in $TSS_DIR." >&2
    exit 1
  fi
)
if [ ! -d "$WEB_DIR/node_modules" ]; then
  echo "ERROR: $WEB_DIR/node_modules missing. Install dependencies once online with 'npm install --legacy-peer-deps' under Node 26." >&2
  exit 1
fi
(
  cd "$WEB_DIR"
  npm run pre-build >/dev/null
)
echo "torus-website, @tkey/tss bundle & tss-nodes dependencies ready."

echo "=== [4/5] Checking torus-node/solidity build artifacts ==="
if [ ! -d "$NODE_DIR/solidity/node_modules" ]; then
  echo "ERROR: $NODE_DIR/solidity/node_modules missing." >&2
  exit 1
fi
if [ ! -f "$NODE_DIR/solidity/build/contracts/NodeList.json" ]; then
  (
    export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
    if [ -s "$NVM_DIR/nvm.sh" ]; then
      # shellcheck disable=SC1090
      . "$NVM_DIR/nvm.sh"
      nvm use 16 >/dev/null 2>&1 || true
    fi
    cd "$NODE_DIR/solidity"
    ./node_modules/.bin/truffle compile
  )
fi
echo "Solidity artifacts ready: $NODE_DIR/solidity/build/contracts/NodeList.json"

echo "=== [5/5] Preparing local runtime directory ==="
mkdir -p "$RUN_DIR" "$RUN_DIR/tss-nodes"
echo "Setup complete. Start the stack with: ./scripts/local-up.sh"
