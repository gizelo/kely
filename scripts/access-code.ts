import { config } from "../src/server/config";
import { pool } from "../src/server/db";
import { createAccessCode, disableAccessCode, listAccessCodes } from "../src/server/studio/access-code";

// node --import tsx scripts/access-code.ts create "Name" | list | disable <id>
// Works on the database in KELY_DATABASE_URL, the local one when it is unset. For the cloud, run it on your own computer
// with --env-file=.env.cloud (docs/studio-deploy.md, "Giving a friend a code").
const [command, value] = process.argv.slice(2);

async function main() {
  // The host only, never the credentials: a code made in the wrong database looks fine and does not work.
  console.log(`Database: ${new URL(config.databaseUrl).hostname}`);
  if (command === "create" && value?.trim()) {
    const { id, code } = await createAccessCode(value);
    const origin = process.env.KELY_BASE_URL ?? config.baseUrl;
    console.log(`Code for ${value.trim()}: ${code}\nEnter it at ${new URL("/studio/sign-in", origin)}\nIt is shown only now. To close it later: disable ${id}`);
  } else if (command === "list") {
    const rows = await listAccessCodes();
    console.table(rows.map(row => ({ id: row.id, name: row.name, posts: row.posts, spent: `$${row.spentUsd.toFixed(2)}`, "last sign-in": row.lastUsedAt?.toISOString().slice(0, 16).replace("T", " ") ?? "never", state: row.disabled ? "closed" : "open" })));
  } else if (command === "disable" && value) {
    console.log(await disableAccessCode(value) ? "The code is closed and its holder is signed out." : "No open code has that id.");
  } else {
    console.error('Use: create "Name" | list | disable <id>');
    process.exitCode = 1;
  }
}

main().finally(() => pool.end());
