#!/usr/bin/env bash
# Runs SQL against the local Postgres container in a read-only session.
# Usage: sql.sh "SELECT ..."   or   sql.sh < query.sql   (local database kely only)
# Read-only is a session default (default_transaction_read_only), which guards against accidents,
# not against a statement that deliberately switches it off.
set -euo pipefail

db=kely

container=kely-local-postgres-1
if ! docker ps --format '{{.Names}}' | grep -qx "$container"; then
  echo "Local Postgres is not running. Start it with: docker compose up -d postgres" >&2
  exit 1
fi

if [[ $# -gt 0 ]]; then sql="$*"; else sql="$(cat)"; fi

printf '%s\n' "$sql" | docker exec -i -e PGOPTIONS='-c default_transaction_read_only=on' "$container" \
  sh -c 'psql -U "$POSTGRES_USER" -d "$1" -X -v ON_ERROR_STOP=1 -P pager=off' sh "$db"
