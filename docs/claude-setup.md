# Claude Code setup for Kely

Audit of 2026-11-21: how this repository is prepared for work with Claude Code, measured against Anthropic's official documentation as read that day. It records what was changed, what waits for Robert's decision, and why. Nothing was committed.

Sources (code.claude.com, read 2026-11-21):
- [memory](https://code.claude.com/docs/en/memory.md): CLAUDE.md, imports, nested files, `.claude/rules`, AGENTS.md
- [best-practices](https://code.claude.com/docs/en/best-practices.md)
- [settings](https://code.claude.com/docs/en/settings.md) and [permissions](https://code.claude.com/docs/en/permissions.md)
- [skills](https://code.claude.com/docs/en/skills.md), [sub-agents](https://code.claude.com/docs/en/sub-agents.md), [hooks](https://code.claude.com/docs/en/hooks.md)
- [mcp](https://code.claude.com/docs/en/mcp.md), [worktrees](https://code.claude.com/docs/en/worktrees.md), [common-workflows](https://code.claude.com/docs/en/common-workflows.md)

Not read: the sandboxing and settings-reference pages, and the security section of the hooks page (only partly read).

## 1. What the guidance says, in short

| Recommendation | Source |
|---|---|
| CLAUDE.md under ~200 lines. Keep only what Claude cannot derive from code: exact commands, gotchas, environment needs, non-obvious conventions. Remove contradictions. | memory, best-practices |
| Instructions are context, not enforcement. Enforce "must never" rules with deny rules, hooks or the sandbox. | best-practices |
| Area-specific rules go in `.claude/rules/*.md` with `paths:` frontmatter; they load when Claude touches a matching file. Nested `CLAUDE.md` files load on demand the same way. | memory |
| `@path` imports are loaded in full at startup, so they cost context just like inline text. | memory |
| AGENTS.md is read only when no CLAUDE.md exists. To use both, import it with `@AGENTS.md`. | memory |
| Repeated procedures belong in skills (`.claude/skills/<name>/SKILL.md`): the description drives auto-invocation, keep the file under 500 lines, put scripts next to it. `allowed-tools` pre-approves tools while the skill runs. | skills |
| Subagents isolate high-volume work and enforce constraints: a restricted tool list and a focused prompt. Commit project agents. | sub-agents |
| Give Claude a way to check its work (tests, type check, screenshot) and ask for the command plus its output as evidence. | best-practices |
| Settings: `.claude/settings.json` (shared), `.claude/settings.local.json` (personal, gitignored). Deny beats ask beats allow. Project allow rules wait for workspace trust; deny and ask apply at once. | settings, permissions |
| Protect secrets with `Read(./.env)` / `Read(./.env.*)` deny rules. They also catch common read commands such as `cat .env`, but not a script that opens the file itself. OS-level enforcement is the sandbox. | best-practices, permissions |
| Hooks: SessionStart may append `export` lines to `$CLAUDE_ENV_FILE` to set the environment for every Bash call. Exit 2 blocks. Keep the enforced set small and review hooks shipped in a repo. | hooks |
| Parallel work: worktrees (`.claude/worktrees/`, `.worktreeinclude` for gitignored files) isolate edits. Approvals made in a worktree land in the main checkout's `settings.local.json`. | worktrees |

## 2. Audit

### What existed

- `CLAUDE.md`, 58 lines, maintained by the orchestrator. Right size and mostly right content.
- `.claude/launch.json` with `studio` and `studio-live`, pinned to the Node 24 binary. Good.
- `AGENTS.md` (untracked, September).
- No settings, skills, agents, hooks or rules. `.claude/worktrees/` is ignored only through `.git/info/exclude`.
- Robert's global `~/.claude/CLAUDE.md` (tests and comments). Untouched.

### Problems found

| # | Finding | Effect | Fix | Source |
|---|---|---|---|---|
| A1 | Hard rules are enforced only by instruction. No deny rule covers `.env.local`; nothing forces an ask before a commit or a paid run. | One slip in a long session breaks a hard rule. | Deny and ask rules: **proposal in section 4, for Robert.** | best-practices |
| A2 | `AGENTS.md` is never loaded, because CLAUDE.md exists. Its safety boundaries reached Claude only through one CLAUDE.md sentence that mixed history with rules. | Rules were partly implicit. | CLAUDE.md now states every boundary as a hard rule and says what AGENTS.md is. **Replacement text in section 5, for Robert.** | memory |
| A3 | "Local database `kely_fixture` is missing migrations 011–018" is incomplete. `kely_fixture` has no `kely_schema_migration` table at all, so `scripts/migrate.ts` would replay everything from 001 onto it. `migrate.ts` also defaults to `kely_fixture` when `KELY_DATABASE_URL` is unset. | A session told "migrations may be applied locally" could run the default command against the wrong database. | Corrected in CLAUDE.md. `migrate-local.sh` pins `kely_revival` and refuses anything else. | — (checked in the database) |
| A4 | "The local budget ledger is `unavailable`, so live OpenAI calls are blocked locally" and "signup is disabled" are true only for the September path. Studio live calls and studio sign-up work. | Contradicts the studio instructions. | Scoped to the September path in CLAUDE.md. | memory ("remove contradictions") |
| A5 | No verification procedure. Every session rediscovered Node 24, the test command and how to walk through the flow. The walkthrough harnesses exist only in session scratchpads. | Repeated work and inconsistent evidence. | `verify-change` skill with a script; `studio-reviewer` agent. Follow-up: a repo walkthrough script (section 6). | best-practices, skills |
| A6 | Standing rules lived in chat briefs: file ownership in a shared checkout, never stop the dev server on 3130, the shared browser pane is signed in as someone else, test accounts. | Long briefs, rules lost when a brief forgets one. | "Working beside other sessions" in CLAUDE.md; `session-brief` skill. | best-practices |
| A7 | About twenty untracked September docs in `docs/` conflict with the revival. | A session reading them may follow obsolete process. | Path-scoped rule `.claude/rules/docs.md` says which docs are current. | memory |
| A8 | Studio working rules sit in a 126-line contract that a session may not open before editing. | Contract breaches found later in review. | Path-scoped rule `.claude/rules/studio.md`: a short digest plus "read the contract", loaded only when studio files are touched. | memory |
| A9 | Many user-level MCP connectors (Vercel, Gmail, Figma, Notion…) are connected in every session; none is used for Kely. | Tool names and server instructions cost context in every session. | Robert's call, at user level: turn off connectors he does not need for Kely sessions. No `.mcp.json` is needed. | best-practices, mcp |
| A10 | `.claude/worktrees/` is not in `.gitignore`; it is excluded only in this clone's `.git/info/exclude`. | A fresh clone would show worktrees as untracked. | Add `.claude/worktrees/` to `.gitignore` (outside this audit's area; one line). | worktrees |

What I did not move: the studio contract is not imported into CLAUDE.md with `@`, because imports load in full every session. The path-scoped rule points to it instead. No nested `CLAUDE.md` was added under `src/`, because `.claude/rules/` with `paths:` does the same job without touching other sessions' directories.

## 3. Changes applied

| Path | What | Why |
|---|---|---|
| `CLAUDE.md` | Restructured: hard rules first (all kept), phase, commands, skills, working beside other sessions, local surprises (corrected), map, AGENTS.md status. 70 lines. | A2–A6 |
| `.claude/settings.json` | Only the SessionStart hook below. No permissions. | Friction 1 |
| `.claude/hooks/node24-path.sh` | Appends `export PATH="<newest nvm v24>/bin:$PATH"` to `$CLAUDE_ENV_FILE`. Never blocks: exits 0 and does nothing without nvm Node 24. Runs in milliseconds. | Friction 1 |
| `.claude/skills/run-studio/` | `status.sh` reports who holds 3130 and whether it is LIVE or canned (from the launcher's arguments), whether Postgres is up, and pending migrations. SKILL.md gives the modes, flags, costs and the test-account rule. | Friction 4 |
| `.claude/skills/verify-change/` | `verify.sh` runs tsc and unit tests on Node 24 and prints only the summary lines. `--integration` adds the studio integration suites, which make their own throwaway database, and reports the September suites as skipped. `--integration-all` also migrates `kely_fixture_test` and runs the September suites against it. SKILL.md describes the two walkthrough patterns and what to report. | Friction 6 |
| `.claude/skills/local-db/` | `sql.sh` runs read-only psql against `kely_revival` or `kely_fixture`. `migrate-local.sh [--check]` applies migrations to `kely_revival` only, with the URL fixed in the script. | Friction 2, 3 |
| `.claude/skills/check-spend/` | `spend.sh [--cap N] [--owner email]`: totals computed the way the guard computes them, then per day and model, then the last 10 calls. | Friction 4 |
| `.claude/skills/session-brief/` | Brief template: task, why, owned paths, spend authorisation, done means, report. Standing rules are not repeated, since CLAUDE.md loads in every session. | Friction 5 |
| `.claude/agents/studio-reviewer.md` | Read-only reviewer (no Edit or Write) on Opus. Checks a studio diff against the contract: boundaries, zod-validated model output, owner scoping, spend guard, nothing deleted, contract drift, tests and comments rules, secrets. | Recurring role: the area reports and the current code-review session do this by hand each round. |
| `.claude/rules/studio.md` | Digest of the contract, loaded for studio paths, `migrations/` and `scripts/studio-*`. | A8 |
| `.claude/rules/docs.md` | Which docs are current, loaded for `docs/**`. | A7 |

No skill uses `allowed-tools`, because it would pre-approve tools and widen what Claude may do without asking.

**How each was tested (2026-11-21):**
- `sql.sh`: a read returned 39 posts. `CREATE TABLE` was refused ("read-only transaction"). `--db postgres` was refused.
- `migrate-local.sh --check`: "all applied" for `kely_revival`. A `kely_fixture` argument was refused. The exact `migrate.ts` invocation it uses ran as a no-op on `kely_revival` ("Kely schema is ready").
- `spend.sh`: committed $1.1484 of 279 calls, $5.85 left under 7. The owner filter works, and an injection-shaped `--owner` was refused.
- `status.sh`: detected Robert's running server as LIVE (pid 14849, launched with `studio-dev.mjs --live`).
- `verify.sh` (re-run 2026-11-21 after a fix):
  - default: tsc clean, 235/235 unit tests passing;
  - `--integration`: also 12/12 studio integration tests, and the 14 September files reported as skipped, in about 14 s;
  - `--integration-all`: September suites 45/46 in about 2 min 40 s.
  - The first version ran every integration file without `KELY_DATABASE_URL`, so the 14 September files failed their `kely_fixture_test` guard before any test ran.
  - The one remaining failure, `cloud-foundation.test.ts` "cloud import preserves exposure…", is a defect in that test: it builds its schema from migrations 011 and 018 only, while `reconcilePrivateStorage` now also queries `brand_material`. It is documented in the skill. No database was left behind.
- Hook: with a temporary `CLAUDE_ENV_FILE` it wrote the export line, and sourcing it gave `node v24.13.1`. Without `CLAUDE_ENV_FILE` it exits 0 and does nothing. Not yet seen in a real session start, because hooks load when a session starts. The first new session should show `node -v` = v24 in Bash.

## 4. Permission proposal (Robert decides, not applied)

> **Applied 2026-11-21, reduced by Robert's choice:** the `allow` list below and a `deny` on reading `.env`, `.env.local` and `.env.*.local` (`.env.example` stays readable). The `ask` rules, the git denies and the OS sandbox were left out as more caution than this project needs.

Merge this into `.claude/settings.json`; the `hooks` block stays as it is. Project allow rules take effect after workspace trust, while deny and ask rules apply at once. Robert can also put the allow part into his personal `.claude/settings.local.json` instead.

```json
{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "permissions": {
    "deny": [
      "Read(./.env)",
      "Read(./.env.*)",
      "Edit(./.env)",
      "Edit(./.env.*)",
      "Bash(git push --force *)",
      "Bash(git reset --hard *)",
      "Bash(git stash *)",
      "Bash(git clean *)"
    ],
    "ask": [
      "Bash(git commit *)",
      "Bash(git push *)",
      "Bash(node scripts/studio-dev.mjs --live *)",
      "Bash(node --env-file=.env.local *)"
    ],
    "allow": [
      "Bash(./node_modules/.bin/tsc --noEmit)",
      "Bash(.claude/skills/verify-change/scripts/verify.sh *)",
      "Bash(.claude/skills/run-studio/scripts/status.sh)",
      "Bash(.claude/skills/local-db/scripts/sql.sh *)",
      "Bash(.claude/skills/local-db/scripts/migrate-local.sh *)",
      "Bash(.claude/skills/check-spend/scripts/spend.sh *)",
      "Bash(docker compose up -d postgres)",
      "Bash(node --import tsx --test *)"
    ]
  }
}
```

| Entry | Allows or stops | Risk |
|---|---|---|
| deny `Read(./.env)`, `Read(./.env.*)` | Stops Read, Grep, Glob, `@` mentions and common read commands (`cat .env.local`) on env files. | Also blocks `.env.example`. A script that opens the file itself is not caught; only the sandbox stops that. |
| deny `Edit(./.env*)` | Stops Claude writing env files. | None for normal work. |
| deny `git push --force`, `reset --hard`, `stash`, `clean` | Stops the commands that destroy other sessions' uncommitted work in the shared checkout. | Robert runs them himself when he needs them. |
| ask `git commit`, `git push` | Every commit or push asks, matching "no commits without да". | One click per commit. |
| ask `studio-dev.mjs --live` | Starting a live server asks. | `preview_start studio-live` goes through the app, not Bash, so it is not covered. The spend guard remains the hard stop. |
| ask `node --env-file=.env.local *` | Any script that loads the key (live evals, live harnesses) asks. | A script can still read the key without this flag; the guard and the review are the backstop. |
| allow `tsc --noEmit` | Type check without a prompt. | None: reads code, writes nothing (`noEmit`). |
| allow `verify.sh *` | tsc and tests without a prompt. | Tests run repository code. Integration tests create and drop `kely_studio_test_*` databases, and `--integration-all` applies pending migrations to `kely_fixture_test`. |
| allow `status.sh` | Reads ports, processes, Docker and migration state. | None. |
| allow `sql.sh *` | Read-only SQL on `kely_revival` and `kely_fixture`. | Read-only is a session default: a statement written to switch it off on purpose would get through. Rows contain test users' emails. |
| allow `migrate-local.sh *` | Applies pending migrations to local `kely_revival` without a prompt, as the hard rules already allow. | A bad migration changes local data. It runs in one transaction and cannot reach the cloud, because the URL is fixed. |
| allow `spend.sh *` | Reads `studio_spend`. | None. |
| allow `docker compose up -d postgres` | Starts the local database. | None. |
| allow `node --import tsx --test *` | Runs a single test file. | Runs any `.ts` file Claude wrote as a "test", so it is effectively arbitrary local code. Drop it if that is too wide; `verify.sh` covers the full suite. |

Not proposed, by design: any allow rule for live or paid commands, for reading `.env*`, or for `docker exec … psql` in general (that path can write and delete).

**Paid runs Robert already approved in chat (friction 2).** The approval is given in the orchestrator's chat, but the prompt appears in the session that runs the command. Two options, both Robert's choice:
1. He answers that session's prompt when it appears. This is the safe default; the ask rules above make the prompt predictable.
2. For one approved run, he adds a narrow temporary allow line to `.claude/settings.local.json`, such as `"Bash(node --env-file=.env.local --import tsx scripts/studio-evals.ts judge *)"`, and removes it afterwards. The spend guard (USD 7) still caps the cost.

**Optional, stronger:** enable the sandbox (`/sandbox`), which applies the Read deny rules at OS level, including to scripts. I did not read the sandboxing page in full, so test it on one session before relying on it.

## 5. AGENTS.md: proposed replacement (Robert decides)

Claude Code ignores `AGENTS.md` here, but other agents (Codex and similar) read it, and its September text sends them to `docs/delivery.md` with a USD 10 ceiling. Proposed full replacement:

```markdown
# Kely: agent entry point

Read `CLAUDE.md` first. It holds the current rules, commands and status (Claude Code loads it automatically).

The September 2026 version of this file is superseded. Its coordination process (`docs/delivery.md` assignments, coordinator reports), its USD 10 ceiling and its fixtures-only rule no longer apply. Its safety boundaries are kept in `CLAUDE.md` under "Hard rules".
```

The other option is to delete `AGENTS.md`, since CLAUDE.md now carries everything that still applies.

## 6. Friction list and what fixes each item

| Friction | Mechanism | State |
|---|---|---|
| Default shell Node is 22, `pnpm` fails | SessionStart hook sets the PATH. Skill scripts pin Node 24 themselves. CLAUDE.md has the fallback command. | Applied; hook to be confirmed in the next new session |
| Stopped by permission checks on a local migration | `migrate-local.sh`: one fixed command that only reaches `kely_revival` and can be allowlisted | Script applied; allow rule proposed |
| Stopped on a paid script Robert had allowed in chat | Ask rules make the prompt predictable; a temporary narrow allow in `settings.local.json` for an approved run | Proposed (section 4) |
| Reading the local database needs a long `docker exec` | `local-db` skill, `sql.sh` | Applied |
| One port, live and image flags, spend guard | `run-studio` skill (`status.sh` shows the running mode), `check-spend` skill | Applied |
| Every brief repeats the same rules | CLAUDE.md loads in every session; `session-brief` skill carries only task-specific fields | Applied |
| Verification is the same steps each time | `verify-change` skill and `verify.sh`; `studio-reviewer` agent | Applied |

## 7. Recommendations not applied

- **A walkthrough script in the repo** (`scripts/studio-walkthrough.ts`, outside this audit's area). Sessions have rewritten the same handler harness in their scratchpads at least twice (post, voice). A canned walkthrough at $0 that signs up a `@kely.test` user, makes a ready brand and a post, and runs questions → variants → render would make "verify the flow" one command. It needs an owner and Robert's go-ahead.
- **No Stop hook that runs tsc.** The best-practices page suggests one, but in a shared checkout another session's half-finished edit would block every session's stop.
- **No PreToolUse hook for secrets.** The deny rules in section 4 are the documented mechanism. A hook would duplicate them with more false positives (`--env-file=.env.local` is a legitimate pattern).
- **Worktrees.** Keep the shared checkout for sessions with disjoint files, as now. Use a worktree when two sessions must edit the same files. A worktree needs its own `node_modules` and, for live mode, `.env.local`: `.worktreeinclude` can copy it, which spreads the key to more folders. That is Robert's decision. It still shares port 3130 and the database.
- **Turn off unused MCP connectors** for Kely sessions (A9).
- **Clarification for Robert to confirm:** the hard rule now reads "no account creation on outside services" and adds that test users in local `kely_revival` are fine. Sessions have worked this way since 2026-11-19.

## 8. Fresh-context check

Reading only `CLAUDE.md` and what it points to:
- **Run the app:** commands block, then the `run-studio` skill for the running-server check, modes, costs and test account. Yes.
- **Verify a change:** commands block, then the `verify-change` skill. Yes.
- **Every hard rule:** the first section, all seven. The September boundaries that still apply are included, so AGENTS.md is no longer needed for them. Yes.
- **Stay out of other sessions' way:** "Working beside other sessions" and `session-brief`. Yes.

Gap: the current-phase status line ("as of 2026-11-19") is the orchestrator's to update. It does not mention the later rounds (three required questions, Kely-chosen visuals).
