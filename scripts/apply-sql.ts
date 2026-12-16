import "dotenv/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

/**
 * Applies the generated constants, RLS policies, and RPC functions to the
 * live dev database via DATABASE_URL. Safe to re-run: every statement in
 * these files uses CREATE OR REPLACE / IF NOT EXISTS / DROP ... IF EXISTS.
 * All three run in ONE transaction, so a failure leaves none of them half
 * applied (review batch 6). Run `npm run db:backup` first.
 */
const FILES = [
  "src/lib/db/generated/constants.sql",
  "src/lib/db/rls.sql",
  "src/lib/db/rpc.sql",
];

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("begin");
    for (const relPath of FILES) {
      const fullPath = join(__dirname, "..", relPath);
      const sql = readFileSync(fullPath, "utf8");
      console.log(`Applying ${relPath}...`);
      await client.query(sql);
      console.log(`  OK`);
    }
    await client.query("commit");
    console.log("Committed.");
  } catch (err) {
    await client.query("rollback");
    console.error("Rolled back: nothing was applied.");
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("FAILED:", err.message);
  process.exit(1);
});
