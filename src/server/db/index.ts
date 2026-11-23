import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import { config } from "../config";
import * as schema from "./schema";

const shared = globalThis as unknown as { kelyPool?: Pool };
function createPool() {
  const created = new Pool({ connectionString: config.databaseUrl, max: 6 });
  // Without a listener, an idle connection closed by Postgres (restart, failover) is an uncaught exception that ends the process.
  created.on("error", error => console.error("An idle database connection was closed.", { message: error.message }));
  return created;
}

export const pool = shared.kelyPool ?? createPool();
shared.kelyPool = pool;
export const db = drizzle(pool, { schema });

export async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
