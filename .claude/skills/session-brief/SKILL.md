---
name: session-brief
description: Template for briefing a new Claude session or subagent on Kely, so briefs stay short. Use when the orchestrator writes a start_session or Agent prompt for work in this repository.
---

# Session brief

Every session started in this checkout loads `CLAUDE.md` with the hard rules, commands and skills. Do not restate them in the brief. Write only what the new session cannot know:

```markdown
Task: <one or two sentences; the outcome, not the steps>

Why: <the product reason or Robert's words, quoted if he said them>

You own: <paths you may write>. Do not touch: <paths other active sessions own>; read anything.
Other sessions in this checkout now: <name: paths>, or "none".

Spend: <"no live calls" | "live text calls approved by Robert up to USD X for this task" | "ask first, estimate: …">

Done means: <observable result: a passing check, a page state, a report section>
Verify with: verify-change skill, plus <task-specific check, e.g. canned walkthrough of the variants step>
Report: <docs/studio-reports/<area>.md section | hand-over note in the shared notes folder>, and a short reply in Russian if Robert will read it directly.
```

Additions only when they apply:
- A decision Robert made in chat that is not yet in `CLAUDE.md` or a doc: quote it with its date.
- A migration: "the next free number is NNN; apply to the local kely database with the local-db skill".
- Studio changes: "ask the studio-reviewer agent before you report".

If a standing rule keeps appearing in briefs, move it into `CLAUDE.md` or a skill instead.
