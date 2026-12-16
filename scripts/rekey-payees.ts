/**
 * Gives payments stored before identity matching their identity keys.
 *
 *   npm run money:rekey            dry run: shows counts, changes nothing
 *   npm run money:rekey -- --apply does it, in one transaction
 *
 * Why: rules now match on every key that identifies a payee (exact UPI ID,
 * its masked form, the holder's name; see `matchKeys`). Rows stored earlier
 * have only `payee_key`. This fills `match_keys` for SMS and email rows that
 * have none, keeping the stored key first, and files an inbox row when its
 * new keys meet a rule the user already made. Sorted rows keep their
 * category. It prints counts only, never payee names.
 */
import "dotenv/config";
import { Client } from "pg";
import { matchKeys } from "../src/features/money/parse";
import { pickRule, type PayeeRule, type RuleScope } from "../src/features/money/ingest/rules";

type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

export type RekeyRow = {
  id: string;
  userId: string;
  direction: "debit" | "credit";
  payeeRaw: string;
  payeeKey: string;
  status: string;
  matchKeys: string[] | null;
};

/** A stored rule and its owner. */
export type RuleRow = PayeeRule & { userId: string };

export type RekeyUpdate = {
  id: string;
  matchKeys: string[];
  status?: "confirmed" | "transfer";
  categoryId?: string | null;
};

/**
 * Works out each row's keys and, for inbox rows, the rule they now meet.
 * The stored key stays first; an SMS mask ("mask:?:…") is re-read as SMS.
 * @returns the updates to write, and how many rows needed none.
 */
export function rekeyRows(rows: RekeyRow[], rules: RuleRow[]): { updates: RekeyUpdate[]; skipped: number } {
  const updates: RekeyUpdate[] = [];
  let skipped = 0;
  for (const r of rows) {
    if ((r.matchKeys && r.matchKeys.length) || !r.payeeRaw.trim()) {
      skipped++;
      continue;
    }
    const source = r.payeeKey.startsWith("mask:?:") ? "sms" : "email";
    const keys = [...new Set([r.payeeKey, ...matchKeys(r.payeeRaw, source)].filter((k) => k !== ""))];
    const update: RekeyUpdate = { id: r.id, matchKeys: keys };
    if (r.status === "inbox") {
      const rule = pickRule(rules.filter((x) => x.userId === r.userId), keys, r.direction);
      if (rule) {
        update.status = rule.isTransfer ? "transfer" : "confirmed";
        update.categoryId = rule.isTransfer ? null : rule.categoryId;
      }
    }
    updates.push(update);
  }
  return { updates, skipped };
}

/** Loads SMS and email rows without keys, plus all rules, and writes the updates. */
export async function runRekey(query: Query): Promise<{ keyed: number; filed: number; skipped: number }> {
  const rows = (
    await query(
      `select id, user_id, direction, payee_raw, payee_key, status, match_keys from transactions
        where source in ('sms', 'email') and (match_keys is null or cardinality(match_keys) = 0)`,
    )
  ).rows.map((r) => ({
    id: r.id as string,
    userId: r.user_id as string,
    direction: r.direction as "debit" | "credit",
    payeeRaw: (r.payee_raw as string | null) ?? "",
    payeeKey: (r.payee_key as string | null) ?? "",
    status: r.status as string,
    matchKeys: (r.match_keys as string[] | null) ?? null,
  }));
  const rules: RuleRow[] = (
    await query(`select user_id, match_key, category_id, is_transfer, applies_to from payee_rules`)
  ).rows.map((r) => ({
    userId: r.user_id as string,
    matchKey: r.match_key as string,
    categoryId: (r.category_id as string | null) ?? null,
    isTransfer: r.is_transfer as boolean,
    appliesTo: r.applies_to as RuleScope,
  }));
  const { updates, skipped } = rekeyRows(rows, rules);
  let filed = 0;
  for (const u of updates) {
    if (u.status) {
      filed++;
      await query(
        `update transactions set match_keys = $2, status = $3, category_id = $4, filed_by = 'rule', filed_at = now()
          where id = $1 and status = 'inbox'`,
        [u.id, u.matchKeys, u.status, u.categoryId ?? null],
      );
    } else {
      await query(`update transactions set match_keys = $2 where id = $1`, [u.id, u.matchKeys]);
    }
  }
  return { keyed: updates.length, filed, skipped };
}

async function main() {
  const apply = process.argv.includes("--apply");
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const query: Query = (sql, params) => client.query(sql, params);
  try {
    await query("begin");
    const r = await runRekey(query);
    await query(apply ? "commit" : "rollback");
    console.log(apply ? "Applied." : "Dry run: nothing was changed. Re-run with --apply.");
    console.log(`Rows keyed: ${r.keyed}. Inbox rows filed by an existing rule: ${r.filed}. Already keyed or no payee: ${r.skipped}.`);
  } catch (err) {
    await query("rollback").catch(() => undefined);
    throw err;
  } finally {
    await client.end();
  }
}

if (typeof require !== "undefined" && require.main === module) {
  main().catch((err) => {
    console.error("FAILED:", err.message);
    process.exit(1);
  });
}
