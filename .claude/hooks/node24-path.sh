#!/usr/bin/env bash
# SessionStart hook: puts the newest nvm Node 24 first on PATH for every Bash call of the session.
# The login shell defaults to Node 22, where pnpm fails on an auto-install (package.json engines: >=24 <25).
# Never blocks: without nvm Node 24 or CLAUDE_ENV_FILE it does nothing.
node24="$(ls -d "$HOME"/.nvm/versions/node/v24.* 2>/dev/null | sort -V | tail -1)"
[[ -n "${CLAUDE_ENV_FILE:-}" && -x "$node24/bin/node" ]] || exit 0
printf 'export PATH="%s/bin:$PATH"\n' "$node24" >> "$CLAUDE_ENV_FILE"
exit 0
