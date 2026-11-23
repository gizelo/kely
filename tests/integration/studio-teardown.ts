import type { Pool } from "pg";

/**
 * Waits for the studio's background steps and the slide renderer, ends the app's pool, and drops the test database
 * once Postgres holds no session on it. pg-pool resolves `end()` as soon as its clients are removed, before their
 * sockets close; a forced drop in that gap terminates a closing session, and the pool, which has no error listener,
 * turns that into an uncaught exception.
 */
export async function dropStudioTestDatabase(admin: Pool, database: string, pool: Pool | undefined) {
  if (pool) {
    const { stepsIdle } = await import("../../src/server/studio/background");
    const { closeRenderer } = await import("../../src/server/studio/visual/renderer");
    await stepsIdle();
    await closeRenderer();
    await pool.end();
  }
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const { rows: [row] } = await admin.query<{ sessions: number }>("SELECT count(*)::int AS sessions FROM pg_stat_activity WHERE datname=$1", [database]);
    if (row.sessions === 0) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.end();
}
