/**
 * Issues, lists and revokes forwarder tokens (MacroDroid phones, the Gmail
 * script) from the Mac, over DATABASE_URL.
 *
 *   npm run money:token -- issue  --user-email <email> --label "My phone"
 *   npm run money:token -- list   --user-email <email>
 *   npm run money:token -- revoke --id <token id>
 *
 * Why a script: the app signs in with Google, so there is no password session
 * to call fn_issue_ingest_token with, and auth.uid() is null in the SQL
 * editor. This applies the same rules as that function: 64 hex characters
 * from a CSPRNG, only the SHA-256 stored, at most 5 active per person, the
 * plaintext printed once and never written anywhere.
 */
import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import { Client } from "pg";

export const MAX_ACTIVE_TOKENS = 5;

type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

/** 32 random bytes as 64 lower-case hex characters. */
export function newToken(): string {
  return randomBytes(32).toString("hex");
}

/** The stored form: lower-case hex SHA-256. Must match the ingest function's sha256Hex. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

async function userIdFor(query: Query, email: string): Promise<string> {
  const r = await query(`select id from auth.users where lower(email) = lower($1)`, [email]);
  if (!r.rows.length) throw new Error(`No Habiteer account with email ${email}.`);
  return r.rows[0].id as string;
}

/** Issues a token and returns its plaintext. The caller prints it once. */
export async function issueToken(query: Query, email: string, label: string): Promise<{ id: string; token: string }> {
  const clean = label.trim();
  if (clean.length === 0 || clean.length > 60) throw new Error("Label must be 1-60 characters.");
  const userId = await userIdFor(query, email);
  const active = await query(`select count(*)::int as n from ingest_tokens where user_id = $1 and revoked_at is null`, [userId]);
  if ((active.rows[0].n as number) >= MAX_ACTIVE_TOKENS) {
    throw new Error(`Already ${MAX_ACTIVE_TOKENS} active tokens. Revoke one first.`);
  }
  const token = newToken();
  const r = await query(
    `insert into ingest_tokens (user_id, label, token_hash) values ($1, $2, $3) returning id`,
    [userId, clean, hashToken(token)],
  );
  return { id: r.rows[0].id as string, token };
}

/** Lists a person's tokens by label and dates. Never selects the hash. */
export async function listTokens(query: Query, email: string) {
  const userId = await userIdFor(query, email);
  const r = await query(
    `select id, label, created_at, last_used_at, revoked_at from ingest_tokens where user_id = $1 order by created_at desc`,
    [userId],
  );
  return r.rows;
}

export async function revokeToken(query: Query, id: string): Promise<void> {
  const r = await query(`update ingest_tokens set revoked_at = now() where id = $1 and revoked_at is null returning id`, [id]);
  if (!r.rows.length) throw new Error("No active token with that id.");
}

function arg(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const query: Query = (sql, params) => client.query(sql, params);
  try {
    if (command === "issue") {
      const { id, token } = await issueToken(query, arg(args, "--user-email") ?? "", arg(args, "--label") ?? "");
      console.log(`Token id: ${id}`);
      console.log(`Token (shown once, paste it into the forwarder now):\n\n  ${token}\n`);
    } else if (command === "list") {
      console.table(await listTokens(query, arg(args, "--user-email") ?? ""));
    } else if (command === "revoke") {
      await revokeToken(query, arg(args, "--id") ?? "");
      console.log("Revoked.");
    } else {
      console.error('Usage: npm run money:token -- issue --user-email <email> --label "<label>" | list --user-email <email> | revoke --id <id>');
      process.exitCode = 1;
    }
  } finally {
    await client.end();
  }
}

// Run only as a CLI (tsx), not when a test imports the helpers.
if (typeof require !== "undefined" && require.main === module) {
  main().catch((err) => {
    console.error("FAILED:", err.message);
    process.exit(1);
  });
}
