#!/usr/bin/env bash
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=local-common.sh
. "$SCRIPT_DIR/local-common.sh"

all_ok=0

printf "%-28s %-8s %s\n" "SERVICE" "STATE" "DETAILS"
printf "%-28s %-8s %s\n" "-------" "-----" "-------"

# 1. Ganache + 3 NodeList bytecodes
blk="$(json_rpc_call "$GANACHE_URL" "eth_blockNumber" "[]" | json_field_py 'data.get("result")' || true)"
if [ -n "$blk" ]; then
  nl_ok=true
  nl_summary=""
  for cluster in "${CLUSTER_NAMES[@]}"; do
    addr="$(cluster_nodelist_addr "$cluster")"
    code="$(json_rpc_call "$GANACHE_URL" "eth_getCode" "[\"$addr\",\"latest\"]" | json_field_py 'data.get("result")' || true)"
    if [ -n "$code" ] && [ "$code" != "0x" ] && [ "$code" != "0x0" ]; then
      nl_summary="${nl_summary} ${cluster}=$addr"
    else
      nl_ok=false
      nl_summary="${nl_summary} ${cluster}=MISSING($addr)"
    fi
  done
  if [ "$nl_ok" = true ]; then
    printf "%-28s %-8s %s\n" "Ganache + 3 NodeLists" "UP" "$GANACHE_URL (block=$blk)${nl_summary}"
  else
    printf "%-28s %-8s %s\n" "Ganache + 3 NodeLists" "DOWN" "$GANACHE_URL (block=$blk)${nl_summary}"
    all_ok=1
  fi
else
  printf "%-28s %-8s %s\n" "Ganache + 3 NodeLists" "DOWN" "$GANACHE_URL unreachable"
  all_ok=1
fi

# 2. 15 Torus Go Nodes (3 clusters x 5)
for cluster in "${CLUSTER_NAMES[@]}"; do
  jbase="$(cluster_jrpc_base "$cluster")"
  tmbase="$(cluster_tm_base "$cluster")"
  for idx in 0 1 2 3 4; do
    node_num=$((idx + 1))
    jport=$((jbase + node_num))
    tport=$((tmbase + idx * 2))
    msg="$(json_rpc_call "http://127.0.0.1:$jport/jrpc" "Ping" '{"message":"ok"}' | json_field_py 'data.get("result", {}).get("message")' || true)"
    scount="$(json_rpc_call "http://127.0.0.1:$jport/debug" "ShareCount" '{}' | json_field_py 'data.get("result", {}).get("count")' || true)"
    peers="$(curl -sS --max-time 2 "http://127.0.0.1:$tport/net_info" 2>/dev/null | json_field_py 'data.get("result", {}).get("n_peers")' || true)"
    if [ -n "$msg" ]; then
      if [ "$node_num" -eq 1 ]; then
        scount_num="${scount:-0}"
        peers_num="${peers:-0}"
        if ! [[ "$scount_num" =~ ^[0-9]+$ ]] || [ "$scount_num" -lt 5 ] || ! [[ "$peers_num" =~ ^[0-9]+$ ]] || [ "$peers_num" -lt 4 ]; then
          all_ok=1
        fi
      fi
      printf "%-28s %-8s %s\n" "${cluster}-go #$node_num" "UP" "127.0.0.1:$jport/jrpc (ShareCount=${scount:-?}, TM_peers=${peers:-?})"
    else
      printf "%-28s %-8s %s\n" "${cluster}-go #$node_num" "DOWN" "127.0.0.1:$jport/jrpc unreachable"
      all_ok=1
    fi
  done
done

# 3. PostgreSQL + Metadata Service
pg_status_ok=false
if [[ "$METADATA_PG_URL" == *":5433/"* ]]; then
  if compose_cmd exec -T postgres pg_isready -U torus -d torus_metadata >/dev/null 2>&1; then
    pg_status_ok=true
  fi
elif command -v pg_isready >/dev/null 2>&1; then
  if pg_isready -d "$METADATA_PG_URL" >/dev/null 2>&1; then
    pg_status_ok=true
  fi
elif is_port_listening "$POSTGRES_PORT"; then
  pg_status_ok=true
fi
if [ "$pg_status_ok" = true ]; then
  printf "%-28s %-8s %s\n" "Metadata PostgreSQL" "UP" "127.0.0.1:$POSTGRES_PORT (${METADATA_PG_URL##*/})"
else
  printf "%-28s %-8s %s\n" "Metadata PostgreSQL" "DOWN" "$METADATA_PG_URL unreachable"
  all_ok=1
fi
health="$(curl -sS --max-time 2 "$METADATA_URL/healthz" 2>/dev/null || true)"
mock_status="$(printf '%s' "$health" | json_field_py '"ok" if data.get("ok") is True else None' || true)"
if [ "$mock_status" = "ok" ]; then
  engine="$(printf '%s' "$health" | json_field_py 'data.get("engine", "pg")' || true)"
  entries="$(printf '%s' "$health" | json_field_py 'data.get("keys", 0)' || true)"
  locks="$(printf '%s' "$health" | json_field_py 'data.get("activeLocks", 0)' || true)"
  printf "%-28s %-8s %s\n" "metadata-mock" "UP" "$METADATA_URL/healthz (engine=${engine:-postgresql}, keys=${entries:-0}, locks=${locks:-0})"
else
  printf "%-28s %-8s %s\n" "metadata-mock" "DOWN" "$METADATA_URL/healthz unhealthy or unreachable"
  all_ok=1
fi

# 3b. 15 Local TSS Nodes (3 clusters x 5)
for cluster in "${CLUSTER_NAMES[@]}"; do
  tbase="$(cluster_tss_base "$cluster")"
  for node_num in 1 2 3 4 5; do
    tss_port=$((tbase + node_num))
    tss_health="$(curl -sS --max-time 2 "http://127.0.0.1:$tss_port/healthz" 2>/dev/null || true)"
    tss_ok="$(printf '%s' "$tss_health" | json_field_py '"ok" if data.get("status") == "ok" else None' || true)"
    if [ "$tss_ok" = "ok" ]; then
      tss_addr="$(printf '%s' "$tss_health" | json_field_py 'data.get("address", "")' || true)"
      printf "%-28s %-8s %s\n" "${cluster}-tss #$node_num" "UP" "http://127.0.0.1:$tss_port (addr=${tss_addr:-?})"
    else
      printf "%-28s %-8s %s\n" "${cluster}-tss #$node_num" "DOWN" "http://127.0.0.1:$tss_port/healthz unreachable"
      all_ok=1
    fi
  done
done

# 4. saral-poc-website
web_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$WEB_URL/" || true)"
web_code="${web_code:-000}"
web_pid=""
if [ -f "$RUN_DIR/saral-poc-website.pid" ]; then
  web_pid="pid=$(tr -d '[:space:]' < "$RUN_DIR/saral-poc-website.pid")"
fi
if [ "$web_code" = "200" ]; then
  printf "%-28s %-8s %s\n" "saral-poc-website" "UP" "$WEB_URL (HTTP $web_code${web_pid:+, $web_pid})"
else
  printf "%-28s %-8s %s\n" "saral-poc-website" "DOWN" "$WEB_URL returned HTTP $web_code"
  all_ok=1
fi

exit "$all_ok"
