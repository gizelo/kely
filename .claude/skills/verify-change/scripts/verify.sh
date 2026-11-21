#!/usr/bin/env bash
# Type check and unit tests on Node 24. --integration also runs tests/integration (needs local Postgres).
set -uo pipefail

root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
cd "$root"
export PATH="$HOME/.nvm/versions/node/v24.13.1/bin:$PATH"
status=0

echo "== tsc --noEmit (node $(node -v))"
if ./node_modules/.bin/tsc --noEmit; then echo "tsc: clean"; else echo "tsc: FAILED"; status=1; fi

echo "== unit tests"
log="$(mktemp)"
if node --import tsx --test tests/*.test.ts >"$log" 2>&1; then
  grep -E '^ℹ (tests|pass|fail) ' "$log"
else
  grep -E '^✖|^ℹ (tests|pass|fail) ' "$log" | head -40
  echo "unit tests: FAILED (full log: $log)"; status=1
fi

if [[ "${1:-}" == "--integration" ]]; then
  echo "== integration tests"
  if node --import tsx --test --test-concurrency=1 tests/integration/*.test.ts >"$log" 2>&1; then
    grep -E '^ℹ (tests|pass|fail) ' "$log"
  else
    grep -E '^✖|^ℹ (tests|pass|fail) ' "$log" | head -40
    echo "integration tests: FAILED (full log: $log)"; status=1
  fi
fi

exit $status
