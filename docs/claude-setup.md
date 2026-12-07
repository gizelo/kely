# Claude Code setup for Kely

How this repository is prepared for work with Claude Code. The setup follows Anthropic's documentation on memory, settings, skills, sub-agents and hooks (code.claude.com/docs, read 2026-11-21).

## What loads when

| File | Loads | Holds |
|---|---|---|
| `CLAUDE.md` | Every session | Hard rules, current state, commands, skills, working beside other sessions, local surprises, map. Kept short: only what Claude cannot derive from the code. |
| `AGENTS.md` | Never by Claude Code (it reads `CLAUDE.md` instead) | A pointer to `CLAUDE.md` and the contract, for other tools. |
| `.claude/rules/studio.md` | When a session touches `src/`, `migrations/` or `scripts/studio-*` | A digest of `docs/studio-architecture.md` and the instruction to read the contract before changing code. |
| `.claude/rules/docs.md` | When a session touches `docs/` | Which docs are current; untracked files in `docs/` are Robert's private notes. |
| `.claude/skills/*/SKILL.md` | On demand, by description | Repeated procedures, each with its scripts. |
| `.claude/agents/studio-reviewer.md` | When asked, or proactively after a studio change | A read-only reviewer that checks a diff against the contract and the hard rules. |

The contract is not imported into `CLAUDE.md` with `@`, because imports load in full in every session; the path-scoped rule points to it instead.

## Settings and hooks

`.claude/settings.json` (shared):

- **SessionStart hook** `.claude/hooks/node24-path.sh`: appends `export PATH="<newest nvm v24>/bin:$PATH"` to `$CLAUDE_ENV_FILE`, so every Bash call runs on Node 24. It never blocks and does nothing without nvm Node 24.
- **Deny**: reading `.env`, `.env.local` and `.env.*.local`. `.env.example` stays readable. Scripts may still load `.env.local` with `node --env-file`.
- **Allow**: the type check, the test runner, the skill scripts and `docker compose up -d postgres`.

Commits, pushes and live runs are not pre-approved; the hard rules in `CLAUDE.md` require Robert's "да" for them.

`.claude/launch.json` starts the dev server on port 3130 for the browser pane: `studio` (canned), `studio-live`, `studio-live-images`, pinned to the Node 24 binary.

`.claude/worktrees/` is in `.gitignore`.

## Skills

| Skill | Scripts | Use |
|---|---|---|
| `run-studio` | `status.sh` | Who holds port 3130 and in which mode, whether Postgres is up, pending migrations; how to start canned, guest or live, and get a test account. |
| `verify-change` | `verify.sh [--integration]` | Type check and unit tests on Node 24; `--integration` adds the suites in `tests/integration/`, which build their own throwaway database from `migrations/`. |
| `local-db` | `sql.sh`, `migrate-local.sh [--check]` | Read-only psql against the local `kely` database; apply pending migrations to it. |
| `check-spend` | `spend.sh [--cap N] [--owner email]` | `studio_spend` totals computed the way the guard computes them, per day and model, the last calls. |
| `session-brief` | none | The template for briefing a new session or sub-agent. |

No skill uses `allowed-tools`, so a skill never widens what Claude may do without asking.

## Working in parallel

Several sessions often share the checkout. `CLAUDE.md` gives the standing rules: write only the paths a brief names, never stash, reset or switch branches, reuse the dev server on 3130, use a fresh headless browser context rather than the shared pane. Sessions that may edit the same files work in their own worktree under `.claude/worktrees/`.
