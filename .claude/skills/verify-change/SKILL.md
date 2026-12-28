---
name: verify-change
description: Verify a Kely code change before reporting it done - type check, unit tests, optional integration tests, a walkthrough of the studio flow, and spend. Use after editing src/, tests/, migrations/ or scripts/.
---

# Verify a change

1. Type check and unit tests on Node 24 (about 12 s):

   ```bash
   .claude/skills/verify-change/scripts/verify.sh                  # tsc + tests/*.test.ts
   .claude/skills/verify-change/scripts/verify.sh --integration    # + tests/integration/*.test.ts (~15 s, local Postgres)
   ```

   Each integration suite creates and drops its own `kely_studio_test_*` database from `migrations/`. Any failure is real.

   One file: `node --import tsx --test tests/<name>.test.ts`.

2. If the change shows in the studio flow, walk through it in canned mode first (`run-studio` skill), in a fresh headless browser context, never the shared pane:

   ```bash
   node .claude/skills/verify-change/scripts/walkthrough.mjs http://127.0.0.1:3130 basecamp.com <state.json>
   node .claude/skills/verify-change/scripts/walkthrough.mjs http://127.0.0.1:3130 --recheck <state.json>   # after a restart: exports still download
   ```

   The script needs the server started with `--guest`. It goes landing → first screen → idea → conversation → finished post → two changes by request → undo → export, and takes about 35 s. For a server started with codes, pass one in `WALK_CODE`. `WALK_SHOTS=<path prefix>` saves every screen at 1280 and 390 px. Locally all guests share one client key, so the 6th guest within an hour is refused (`guest_rate_limited`).

   Cloud image: build it, run it with `KELY_RUNTIME=cloud`, `KELY_BASE_URL=https://kely.test`, the lite values from `render.yaml` and a throwaway database, put `scripts/tls-front.mjs <port> <container port>` in front of it (it reads `proxy-key.pem` and `proxy-cert.pem` beside itself: `openssl req -x509 -newkey rsa:2048 -nodes -keyout proxy-key.pem -out proxy-cert.pem -days 2 -subj /CN=kely.test -addext subjectAltName=DNS:kely.test`), and run the walkthrough with `WALK_RESOLVE="MAP kely.test:443 127.0.0.1:<port>"` against `https://kely.test`. Remove the container, image and database afterwards.

   Handlers without a browser: a `.mts` script that sets `KELY_DATABASE_URL=postgresql://kely:kely_local_only@127.0.0.1:55432/kely` and `KELY_RUNTIME=local` before importing anything from `src/`, then calls the real handlers and polls the post. Run it with `node --import tsx <script>`.

   Live only after approval: add `KELY_STUDIO_LIVE=true` and `node --env-file=.env.local` (node reads the key; you never open the file).

3. Text quality: `node --import tsx scripts/studio-evals.ts` (see `docs/studio-evals.md`). Live judges print their worst case and stop without `--confirm-spend`.

4. Spend: if anything ran live, report the before and after from the `check-spend` skill.

5. Studio changes: ask the `studio-reviewer` agent to check the diff against the contract.

Report the commands you ran with their result lines, and say plainly what you did not verify.
