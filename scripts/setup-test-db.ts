import "dotenv/config";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { createClient } from "@supabase/supabase-js";
import { testTarget } from "../src/lib/db/testTarget";

/**
 * Builds the database the DB suite runs against (`npm run test:db`), from
 * nothing: every Drizzle migration in order, then constants, RLS and RPCs,
 * then the suite's sign-in user. For local Supabase (`npx supabase start`)
 * or a second project. Refuses the production project, like the suite does.
 *
 *   npm run db:test-setup
 *
 * Needs TEST_SUPABASE_URL, TEST_SUPABASE_ANON_KEY, TEST_DATABASE_URL,
 * TEST_SERVICE_ROLE_KEY, TEST_USER_EMAIL and TEST_USER_PASSWORD in .env.
 */
async function main() {
  const t = testTarget(process.env);
  const root = join(__dirname, "..");
  const db = new Client({ connectionString: t.databaseUrl });
  await db.connect();
  try {
    const applied = (await db.query(`select to_regclass('public.trackables') is not null as done`)).rows[0].done;
    await db.query("begin");
    if (!applied) {
      const files = readdirSync(join(root, "drizzle")).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
      for (const f of files) {
        const parts = readFileSync(join(root, "drizzle", f), "utf8").split("--> statement-breakpoint");
        for (const s of parts.map((p) => p.trim()).filter(Boolean)) await db.query(s);
      }
      console.log(`Applied ${files.length} migrations.`);
    }
    for (const f of ["src/lib/db/generated/constants.sql", "src/lib/db/rls.sql", "src/lib/db/rpc.sql"]) {
      await db.query(readFileSync(join(root, f), "utf8"));
    }
    await db.query("commit");
    console.log("Applied constants, RLS and RPCs.");
  } catch (err) {
    await db.query("rollback");
    throw err;
  } finally {
    await db.end();
  }

  const serviceKey = process.env.TEST_SERVICE_ROLE_KEY;
  const email = process.env.TEST_USER_EMAIL;
  const password = process.env.TEST_USER_PASSWORD;
  if (!serviceKey || !email || !password) throw new Error("Set TEST_SERVICE_ROLE_KEY, TEST_USER_EMAIL and TEST_USER_PASSWORD.");
  const adminApi = createClient(t.url, serviceKey, { auth: { persistSession: false } });
  const { error } = await adminApi.auth.admin.createUser({ email, password, email_confirm: true });
  if (error && !/already been registered|already exists/i.test(error.message)) throw error;
  console.log(error ? "Sign-in user already exists." : "Created the sign-in user.");
}

main().catch((err) => {
  console.error("FAILED:", err.message);
  process.exit(1);
});
