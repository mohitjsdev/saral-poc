#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")/.."

echo "[1/4] Building saral-node:latest image..."
docker compose build

echo "[2/4] Starting local Ganache Ethereum node..."
docker compose up -d ganache

echo "[3/4] Deploying NodeList contract & configuring Epoch 1 + Whitelist..."
docker compose run --rm --no-deps --entrypoint /torus/localdeploy node_one -rpc http://ganache:8545

echo "[4/4] Starting 5 local Saral nodes..."
docker compose up -d node_one node_two node_three node_four node_five

echo ""
echo "Saral 5-node cluster started! Endpoints:"
echo "  Ganache RPC:   http://localhost:8545"
echo "  Node 1-5 JRPC: http://localhost:18081/jrpc .. http://localhost:18085/jrpc"
echo "  Metrics:       http://localhost:7001/metrics .. http://localhost:7005/metrics"
echo ""
echo "Following logs (Ctrl+C to stop watching, containers keep running):"
docker compose logs -f
