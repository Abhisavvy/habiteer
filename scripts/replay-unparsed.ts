/**
 * Re-runs stored unparsed bank messages through the current parser.
 *
 *   npm run money:replay            dry run: shows what would change, changes nothing
 *   npm run money:replay -- --apply does it, in one transaction
 *
 * Why: a message in a format the parser did not know yet is kept in
 * `unparsed_messages` with its text for 30 days. When a parser for that format
 * ships, this turns those rows into payments (or ignores them, for
 * newsletters) and deletes the rows it resolved. A format that is still
 * unknown keeps its row. Withheld placeholders have no text and are skipped.
 *
 * It goes through `ingestMessage`, the same storing step the Edge Function
 * uses, so dedupe, payee merging and payee rules behave exactly as live. It
 * prints counts only, never message text.
 */
import "dotenv/config";
import { Client } from "pg";
import {
  ingestMessage,
  WITHHELD_BODY,
  type IngestStore,
  type MessageOutcome,
  type PayeePatch,
  type TransactionRow,
} from "../src/features/money/ingest/handler";
import type { MessageSource } from "../src/features/money/parse";
import type { RuleScope } from "../src/features/money/ingest/rules";

type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

export type UnparsedRecord = {
  id: string;
  userId: string;
  source: MessageSource;
  sender: string;
  body: string;
  receivedAt: string;
};

export type ReplayResult = {
  /** Rows the parser now handles: stored, merged, or ignored. Delete them. */
  resolved: string[];
  /** Rows whose text now trips the secret guard. Replace their text with the placeholder. */
  withhold: string[];
  /** Rows still in an unknown format, and withheld placeholders. Leave them. */
  kept: string[];
  counts: Partial<Record<MessageOutcome | "skipped", number>>;
};

const RESOLVED: MessageOutcome[] = ["stored", "duplicate", "ignored", "upcoming"];

/** Replays each row through the live storing step. Never writes a new unparsed row. */
export async function replayUnparsed(
  rows: UnparsedRecord[],
  store: Omit<IngestStore, "touchToken">,
  now: Date,
): Promise<ReplayResult> {
  const result: ReplayResult = { resolved: [], withhold: [], kept: [], counts: {} };
  const count = (k: MessageOutcome | "skipped") => (result.counts[k] = (result.counts[k] ?? 0) + 1);

  for (const row of rows) {
    if (row.body === WITHHELD_BODY) {
      count("skipped");
      result.kept.push(row.id);
      continue;
    }
    const outcome = await ingestMessage(
      row.userId,
      { source: row.source, sender: row.sender, body: row.body, receivedAt: row.receivedAt },
      now,
      store,
      { keepUnparsed: false },
    );
    count(outcome);
    if (RESOLVED.includes(outcome)) result.resolved.push(row.id);
    else if (outcome === "dropped") result.withhold.push(row.id);
    else result.kept.push(row.id);
  }
  return result;
}

/** IngestStore over a direct Postgres connection (service level: RLS does not apply). */
export function pgStore(query: Query): Omit<IngestStore, "touchToken"> {
  return {
    async findRules(userId, keys) {
      const r = await query(
        `select match_key, category_id, is_transfer, applies_to from payee_rules where user_id = $1 and match_key = any($2::text[])`,
        [userId, keys],
      );
      return r.rows.map((x) => ({
        matchKey: x.match_key as string,
        categoryId: (x.category_id as string | null) ?? null,
        isTransfer: x.is_transfer as boolean,
        appliesTo: x.applies_to as RuleScope,
      }));
    },
    async findTransaction(userId, ref, direction) {
      const r = await query(
        `select id, payee_raw, status, match_keys from transactions where user_id = $1 and ref = $2 and direction = $3`,
        [userId, ref, direction],
      );
      return r.rows.length
        ? {
            id: r.rows[0].id as string,
            payeeRaw: r.rows[0].payee_raw as string,
            status: r.rows[0].status as string,
            matchKeys: (r.rows[0].match_keys as string[] | null) ?? null,
          }
        : null;
    },
    async insertTransaction(row: TransactionRow) {
      const r = await query(
        `insert into transactions (user_id, direction, amount_paise, occurred_on, date_approx, instrument, last4,
           channel, payee_raw, payee_key, category_id, status, visibility, source, ref, refund_of_ref, raw_body,
           raw_expires_at, received_at, match_keys)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
         on conflict (user_id, ref, direction) do nothing
         returning id`,
        [row.userId, row.direction, row.amountPaise, row.occurredOn, row.dateApprox, row.instrument, row.last4,
          row.channel, row.payeeRaw, row.payeeKey, row.categoryId, row.status, row.visibility, row.source, row.ref,
          row.refundOfRef, row.rawBody, row.rawExpiresAt, row.receivedAt, row.matchKeys],
      );
      return r.rows.length ? "inserted" : "conflict";
    },
    async updatePayee(id, patch: PayeePatch) {
      await query(
        `update transactions set payee_raw = $2, payee_key = $3, match_keys = $7,
           category_id = case when $4::boolean then $5::uuid else category_id end,
           status = coalesce($6, status)
         where id = $1`,
        [id, patch.payeeRaw, patch.payeeKey, patch.categoryId !== undefined, patch.categoryId ?? null, patch.status ?? null,
          patch.matchKeys],
      );
    },
    async insertUnparsed() {
      throw new Error("The replay never writes unparsed rows.");
    },
  };
}

/** Loads every unparsed row, replays it, and applies the result. Returns counts for printing. */
export async function runReplay(query: Query, now: Date): Promise<ReplayResult> {
  const r = await query(
    `select id, user_id, source, sender, body, received_at from unparsed_messages order by received_at`,
  );
  const rows: UnparsedRecord[] = r.rows.map((x) => ({
    id: x.id as string,
    userId: x.user_id as string,
    source: x.source as MessageSource,
    sender: x.sender as string,
    body: x.body as string,
    receivedAt: new Date(x.received_at as string).toISOString(),
  }));
  const result = await replayUnparsed(rows, pgStore(query), now);
  if (result.resolved.length) await query(`delete from unparsed_messages where id = any($1::uuid[])`, [result.resolved]);
  if (result.withhold.length) {
    await query(`update unparsed_messages set body = $2 where id = any($1::uuid[])`, [result.withhold, WITHHELD_BODY]);
  }
  return result;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const query: Query = (sql, params) => client.query(sql, params);
  try {
    await query("begin");
    const result = await runReplay(query, new Date());
    await query(apply ? "commit" : "rollback");
    console.log(apply ? "Applied." : "Dry run: nothing was changed. Re-run with --apply.");
    console.log("Outcomes:", JSON.stringify(result.counts));
    console.log(`Unparsed rows deleted: ${result.resolved.length}. Withheld: ${result.withhold.length}. Kept: ${result.kept.length}.`);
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
