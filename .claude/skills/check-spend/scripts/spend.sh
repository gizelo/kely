#!/usr/bin/env bash
# Studio model spend from studio_spend in the local kely_revival database, computed the way the
# spend guard computes it (src/server/studio/spend.ts): settled and unknown calls at their booked
# cost, pending calls at their worst case.
# Usage: spend.sh [--cap USD] [--owner <email>]
set -euo pipefail

cap=7
owner=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --cap) cap="$2"; shift 2 ;;
    --owner) owner="$2"; shift 2 ;;
    *) echo "Usage: spend.sh [--cap USD] [--owner <email>]" >&2; exit 2 ;;
  esac
done
[[ "$cap" =~ ^[0-9]+(\.[0-9]+)?$ ]] || { echo "--cap must be a number." >&2; exit 2; }
[[ -z "$owner" || "$owner" =~ ^[A-Za-z0-9._%+@-]+$ ]] || { echo "--owner must be a plain email." >&2; exit 2; }

filter="true"
[[ -n "$owner" ]] && filter="owner_id = (SELECT id FROM \"user\" WHERE email = '$owner')"

"$(dirname "$0")/../../local-db/scripts/sql.sh" <<SQL
\echo 'Whole database (what the guard counts against the cap):'
SELECT round(coalesce(sum(cost_micros) FILTER (WHERE status <> 'pending'), 0) / 1e6, 4) AS committed_usd,
       round(coalesce(sum(worst_case_micros) FILTER (WHERE status = 'pending'), 0) / 1e6, 4) AS pending_worst_usd,
       round($cap - (coalesce(sum(cost_micros) FILTER (WHERE status <> 'pending'), 0)
                   + coalesce(sum(worst_case_micros) FILTER (WHERE status = 'pending'), 0)) / 1e6, 4) AS left_under_cap_usd,
       count(*) AS calls, max(created_at) AS last_call
FROM studio_spend;
\echo 'Scope: ${owner:-all owners}. By day and model:'
SELECT created_at::date AS day, model, count(*) AS calls,
       round(sum(CASE WHEN status = 'pending' THEN worst_case_micros ELSE cost_micros END) / 1e6, 4) AS usd
FROM studio_spend WHERE $filter GROUP BY 1, 2 ORDER BY 1 DESC, 4 DESC LIMIT 15;
\echo 'Last 10 calls:'
SELECT to_char(created_at, 'MM-DD HH24:MI') AS at, step, model, status,
       round(CASE WHEN status = 'pending' THEN worst_case_micros ELSE cost_micros END / 1e6, 4) AS usd
FROM studio_spend WHERE $filter ORDER BY created_at DESC LIMIT 10;
SQL
