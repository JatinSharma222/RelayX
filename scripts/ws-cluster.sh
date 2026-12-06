#!/usr/bin/env bash
# Runs N gateway instances on consecutive ports: WS 8080.., metrics 9091..
# Usage: bun run dev:ws:cluster [N]   (default 4; Ctrl-C stops them all)
# Extra env (e.g. WS_RATE_LIMIT_MULTIPLIER=100) is passed through to every instance.
set -euo pipefail

count="${1:-4}"
cd "$(dirname "$0")/../apps/ws"

# Bun lets two processes bind the same port, so check first instead of silently sharing it.
for ((i = 0; i < count; i++)); do
  for port in $((8080 + i)) $((9091 + i)); do
    if lsof -tiTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
      echo "port $port is already in use — stop the running gateway (bun run dev:ws) first" >&2
      exit 1
    fi
  done
done

pids=()
trap 'kill "${pids[@]}" 2>/dev/null; wait' INT TERM EXIT

for ((i = 0; i < count; i++)); do
  ws_port=$((8080 + i))
  metrics_port=$((9091 + i))
  WS_PORT=$ws_port WS_METRICS_PORT=$metrics_port \
    bun --env-file=../../.env src/index.ts 2>&1 | sed -u "s/^/[ws:$ws_port] /" &
  pids+=($!)
  echo "gateway $((i + 1)): ws :$ws_port  metrics :$metrics_port"
done

wait
