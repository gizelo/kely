#!/usr/bin/env bash
# Type check and unit tests on Node 24.
#   --integration      also the studio integration suites (each creates and drops its own kely_studio_test_* database)
#   --integration-all  also the September suites, against kely_fixture_test after applying its pending migrations
set -uo pipefail

mode="${1:-}"
case "$mode" in ""|--integration|--integration-all) ;; *) echo "Usage: verify.sh [--integration|--integration-all]" >&2; exit 2 ;; esac

root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
cd "$root"
export PATH="$HOME/.nvm/versions/node/v24.13.1/bin:$PATH"
log="$(mktemp)"
status=0

run_tests() { # label, then node --test arguments
  local label="$1"; shift
  echo "== $label"
  if node --import tsx --test "$@" >"$log" 2>&1; then
    grep -E '^ℹ (tests|pass|fail) ' "$log"
  else
    grep -E '^✖|^ℹ (tests|pass|fail) ' "$log" | head -40
    echo "$label: FAILED (full log: $log)"; log="$(mktemp)"; status=1
  fi
}

echo "== tsc --noEmit (node $(node -v))"
if ./node_modules/.bin/tsc --noEmit; then echo "tsc: clean"; else echo "tsc: FAILED"; status=1; fi

run_tests "unit tests" tests/*.test.ts

if [[ -n "$mode" ]]; then
  run_tests "studio integration tests" --test-concurrency=1 tests/integration/studio-*.test.ts
fi

september=(); for file in tests/integration/*.test.ts; do [[ "$file" == */studio-* ]] || september+=("$file"); done
if [[ "$mode" == --integration-all ]]; then
  fixture_test="postgresql://kely:kely_local_only@127.0.0.1:55432/kely_fixture_test"
  echo "== migrate kely_fixture_test"
  if KELY_DATABASE_URL="$fixture_test" KELY_RUNTIME=local KELY_PROVIDER_MODE=fixture KELY_LIVE_ENABLED=false \
       node --import tsx scripts/migrate.ts; then
    KELY_DATABASE_URL="$fixture_test" run_tests "September integration tests (kely_fixture_test)" --test-concurrency=1 "${september[@]}"
  else
    echo "migrate kely_fixture_test: FAILED, September suites not run"; status=1
  fi
elif [[ "$mode" == --integration ]]; then
  echo "== September integration tests: skipped (${#september[@]} files; run with --integration-all)"
fi

exit $status
