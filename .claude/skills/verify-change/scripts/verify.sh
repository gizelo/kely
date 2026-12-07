#!/usr/bin/env bash
# Type check and unit tests on Node 24.
#   --integration  also the integration suites (each creates and drops its own kely_studio_test_* database)
set -uo pipefail

mode="${1:-}"
case "$mode" in ""|--integration) ;; *) echo "Usage: verify.sh [--integration]" >&2; exit 2 ;; esac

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

if [[ "$mode" == --integration ]]; then
  run_tests "integration tests" --test-concurrency=1 tests/integration/*.test.ts
fi

exit $status
