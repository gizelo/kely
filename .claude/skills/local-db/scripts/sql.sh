#!/usr/bin/env bash
# Runs SQL against the local Postgres container in a read-only session.
# Usage: sql.sh [--db kely_revival|kely_fixture] "SELECT ..."   or   sql.sh < query.sql
# Read-only is a session default (default_transaction_read_only), which guards against accidents,
# not against a statement that deliberately switches it off.
set -euo pipefail

db=kely_revival
if [[ "${1:-}" == "--db" ]]; then db="${2:-}"; shift 2; fi
case "$db" in
  kely_revival|kely_fixture) ;;
  *) echo "Only the local databases kely_revival and kely_fixture are allowed." >&2; exit 2 ;;
esac

container=kely-local-postgres-1
if ! docker ps --format '{{.Names}}' | grep -qx "$container"; then
  echo "Local Postgres is not running. Start it with: docker compose up -d postgres" >&2
  exit 1
fi

if [[ $# -gt 0 ]]; then sql="$*"; else sql="$(cat)"; fi

printf '%s\n' "$sql" | docker exec -i -e PGOPTIONS='-c default_transaction_read_only=on' "$container" \
  sh -c 'psql -U "$POSTGRES_USER" -d "$1" -X -v ON_ERROR_STOP=1 -P pager=off' sh "$db"
