#!/usr/bin/env bash
# Applies pending migrations to the local kely_revival database only. The URL is fixed here, so
# .env.local or a cloud KELY_DATABASE_URL in the environment can never be picked up.
# kely_fixture predates the kely_schema_migration tracker; migrate.ts would replay 001 onto it.
# Usage: migrate-local.sh [--check]
set -euo pipefail

check=false
if [[ "${1:-}" == "--check" ]]; then check=true; shift; fi
db=kely_revival
[[ $# -eq 0 ]] || { echo "Usage: migrate-local.sh [--check]  (kely_revival only)" >&2; exit 2; }

root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
here="$(cd "$(dirname "$0")" && pwd)"

applied="$("$here/sql.sh" --db "$db" "SELECT name FROM kely_schema_migration ORDER BY name" 2>/dev/null || true)"
applied="$(printf '%s\n' "$applied" | sed -n 's/^ *\([0-9][0-9]*_[a-z_]*\.sql\) *$/\1/p')"
pending="$(cd "$root/migrations" && ls | grep -E '^[0-9]+_[a-z_]+\.sql$' | sort | while read -r file; do
  printf '%s\n' "$applied" | grep -qx "$file" || echo "$file"
done)"

if [[ -z "$pending" ]]; then echo "$db: all migrations in migrations/ are applied."; exit 0; fi
echo "$db: pending migrations:"; printf '  %s\n' $pending
if $check; then exit 0; fi

export PATH="$HOME/.nvm/versions/node/v24.13.1/bin:$PATH"
cd "$root"
KELY_DATABASE_URL="postgresql://kely:kely_local_only@127.0.0.1:55432/$db" \
KELY_RUNTIME=local KELY_PROVIDER_MODE=fixture KELY_LIVE_ENABLED=false \
  node --import tsx scripts/migrate.ts
