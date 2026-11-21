#!/usr/bin/env bash
# Is studio already running, in which mode, and is the database ready? Reads only.
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"

pid="$(lsof -nP -iTCP:3130 -sTCP:LISTEN -t 2>/dev/null | head -1)"
if [[ -z "$pid" ]]; then
  echo "Port 3130: free."
else
  # The listener is next-server; the studio-dev.mjs launcher that carries --live is two levels up.
  args=""; p="$pid"
  for _ in 1 2 3; do
    args="$args | $(ps -o args= -p "$p" 2>/dev/null)"
    p="$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')"; [[ -n "$p" && "$p" != 1 ]] || break
  done
  if [[ "$args" == *studio-dev.mjs*--live* ]]; then mode="LIVE (real OpenAI calls)"
  elif [[ "$args" == *studio-dev.mjs* ]]; then mode="canned"
  else mode="not studio-dev.mjs: $args"; fi
  echo "Port 3130: in use by pid $pid, mode: $mode. It may belong to Robert or another session; do not stop it without asking."
fi

if docker ps --format '{{.Names}}' | grep -qx kely-local-postgres-1; then
  echo "Postgres: running."
  "$here/../../local-db/scripts/migrate-local.sh" --check
else
  echo "Postgres: not running. Start it with: docker compose up -d postgres"
fi
