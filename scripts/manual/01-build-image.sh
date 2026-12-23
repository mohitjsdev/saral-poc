#!/usr/bin/env bash
# Purpose: Step 1/7 — Check/build the local saral-node:latest Docker image.
#          Compiles /torus/dkgnode and /torus/localdeploy from saral-node/ source.
#          Rebuilds automatically if missing or older than *.go / Dockerfile, or with --build.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../local-common.sh
. "$SCRIPT_DIR/../local-common.sh"

FORCE_BUILD=false
for arg in "$@"; do
  case "$arg" in
    --build|-b) FORCE_BUILD=true ;;
    -h|--help)
      cat <<EOF
Usage: ./scripts/manual/01-build-image.sh [--build]

Purpose:
  Step 1/7 — Ensures the local saral-node:latest Docker image exists and is up to date.
  Pass --build (-b) to force a rebuild from saral-node/.
EOF
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg (use --help)" >&2
      exit 1
      ;;
  esac
done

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
        echo "saral-node source is newer than cached saral-node:latest; rebuilding image..."
        need_torus_build=true
      fi
    fi
  fi
fi

if [ "$need_torus_build" = true ]; then
  echo "Building saral-node:latest via docker compose -p $COMPOSE_PROJECT build node_one..."
  compose_cmd build node_one
else
  echo "Found up-to-date local image saral-node:latest (pass --build to force rebuild)."
fi

echo "Step 1/7 complete! Next: ./scripts/manual/02-start-db-ganache.sh"

