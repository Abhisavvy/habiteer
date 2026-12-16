/**
 * Checks the alert capture against an HDFC savings statement (PLAN-money-p1b.md §4).
 *
 *   npm run money:reconcile -- <statement> --account NNNN --user <email>                # report only
 *   npm run money:reconcile -- <statement> --account NNNN --user <email> --from 2026-09-16 --apply
 *
 * <statement> is NetBanking's plain-text report or "Delimited" download
 * (.txt or .csv), or its Excel download saved as .xlsx. The old .xls format
 * is refused. A plain-text report's own totals are checked against the parse.
 *
 * Every line is matched to a stored payment by UPI reference, then by amount,
 * direction and date ±1 day on this account. The report lists lines missed by
 * alerts, and stored account payments the statement never shows. With
 * --apply, missed lines on or after --from are stored as source='statement'
 * in the inbox (or filed by an existing rule), and the statement's closing
 * balance is saved as a known balance for the bank balance view. A UPI line keeps its real
 * reference, so a late alert for it merges instead of doubling. Re-running
 * changes nothing.
 *
 * The statement file stays outside the repo. Nothing from it is written
 * anywhere but the database.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { matchKeys, payeeKey } from "../src/features/money/parse";
import {
  parseHdfcRows,
  parseStatement,
  statementPayee,
  statementSummary,
  upiRef,
  type StatementLine,
} from "../src/features/money/statement/hdfcStatement";
import { reconcile, type StoredTxn } from "../src/features/money/statement/reconcile";
import { pickRule, type PayeeRule, type RuleScope } from "../src/features/money/ingest/rules";
import { endOfDayIST } from "../src/features/money/ui/balance";

type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }>;
type Rule = PayeeRule;

/** A missed statement line, ready to insert as a stored payment. */
export type MissedRow = {
  direction: "debit" | "credit";
  amountPaise: number;
  occurredOn: string;
  instrument: "account";
  last4: string;
  channel: "upi" | "neft" | "manual";
  payeeRaw: string;
  payeeKey: string;
  matchKeys: string[];
  categoryId: string | null;
  status: "inbox" | "confirmed" | "transfer";
  filedBy: "rule" | null;
  source: "statement";
  ref: string;
};

/**
 * Builds the stored payment for a missed line. UPI lines keep their 12-digit
 * reference; other lines get "stmt:" plus a hash of the line, so a re-run
 * finds the same row. The rule `pickRule` finds for the line's direction files it.
 */
export function missedRow(line: StatementLine, accountLast4: string, rules: Rule[]): MissedRow {
  const payee = statementPayee(line.narration);
  // Statement UPI IDs are written in full, so the "email" form of the key applies.
  const keys = matchKeys(payee, "email");
  const rule = pickRule(rules, keys, line.direction);
  const ref =
    upiRef(line.narration, line.ref) ??
    `stmt:${createHash("sha256").update([line.date, line.direction, line.amountPaise, line.narration, line.ref].join("|")).digest("hex").slice(0, 16)}`;
  return {
    direction: line.direction,
    amountPaise: line.amountPaise,
    occurredOn: line.date,
    instrument: "account",
    last4: accountLast4,
    channel: /^UPI-/i.test(line.narration) ? "upi" : /^(NEFT|IMPS|RTGS)/i.test(line.narration) ? "neft" : "manual",
    payeeRaw: payee,
    payeeKey: payeeKey(payee, "email"),
    matchKeys: keys,
    categoryId: rule && !rule.isTransfer ? rule.categoryId : null,
    status: rule ? (rule.isTransfer ? "transfer" : "confirmed") : "inbox",
    filedBy: rule ? "rule" : null,
    source: "statement",
    ref,
  };
}

/** Lines per month ("2026-09"), oldest first. */
export function monthCounts(lines: StatementLine[]): [string, number][] {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l.date.slice(0, 7), (m.get(l.date.slice(0, 7)) ?? 0) + 1);
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
}

/** Reads a statement file by its extension. */
export async function readStatement(path: string): Promise<StatementLine[]> {
  const lower = path.toLowerCase();
  if (lower.endsWith(".xls")) {
    throw new Error('This is the old .xls format. Download "Delimited" instead, or open it in Excel and save it as .xlsx.');
  }
  if (lower.endsWith(".xlsx")) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path);
    const ws = wb.worksheets[0];
    const rows: unknown[][] = [];
    ws.eachRow({ includeEmpty: false }, (r) => rows.push((r.values as unknown[]).slice(1)));
    return parseHdfcRows(rows);
  }
  return parseStatement(readFileSync(path, "utf8"));
}

const rupees = (paise: number) => `₹${(paise / 100).toFixed(2)}`;

/**
 * The statement's closing balance: the last line that prints one, dated the
 * end of its day in India (PLAN-balance.md), the same moment the balance
 * maths gives statement rows. `coveredFrom` is the first day whose payments
 * are all stored after an --apply: the first line's day, or `from` if later.
 * Null when no line prints a balance.
 */
export function closingBalance(
  lines: StatementLine[],
  from?: string,
): { day: string; balancePaise: number; asOf: string; coveredFrom: string } | null {
  if (!lines.length) return null;
  const first = lines.reduce((m, l) => (l.date < m ? l.date : m), lines[0].date);
  const coveredFrom = from && from > first ? from : first;
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (l.balancePaise !== null) return { day: l.date, balancePaise: l.balancePaise, asOf: endOfDayIST(l.date), coveredFrom };
  }
  return null;
}

/**
 * Runs the check for one user and account, and with `apply` stores the missed
 * lines from `from` on and saves the closing balance as a known balance (once).
 */
export async function runReconcile(
  query: Query,
  lines: StatementLine[],
  opts: { userId: string; accountLast4: string; from?: string; apply: boolean },
) {
  const stored: StoredTxn[] = (
    await query(
      `select id, ref, direction, amount_paise, occurred_on::text as occurred_on, instrument, last4
         from transactions where user_id = $1 and source <> 'sheet'`,
      [opts.userId],
    )
  ).rows.map((r) => ({
    id: r.id as string,
    ref: r.ref as string,
    direction: r.direction as "debit" | "credit",
    amountPaise: Number(r.amount_paise),
    occurredOn: r.occurred_on as string,
    instrument: r.instrument as string,
    last4: (r.last4 as string | null) ?? null,
  }));
  const result = reconcile(lines, stored, opts.accountLast4);

  let inserted = 0;
  let balanceSaved: ReturnType<typeof closingBalance> = null;
  if (opts.apply) {
    const rules: Rule[] = (
      await query(`select match_key, category_id, is_transfer, applies_to from payee_rules where user_id = $1`, [opts.userId])
    ).rows.map((r) => ({
      matchKey: r.match_key as string,
      categoryId: (r.category_id as string | null) ?? null,
      isTransfer: r.is_transfer as boolean,
      appliesTo: r.applies_to as RuleScope,
    }));
    for (const i of result.missed) {
      const l = lines[i];
      if (opts.from && l.date < opts.from) continue;
      const m = missedRow(l, opts.accountLast4, rules);
      const res = await query(
        `insert into transactions (user_id, direction, amount_paise, occurred_on, date_approx, instrument, last4, channel,
           payee_raw, payee_key, match_keys, category_id, status, filed_by, filed_at, visibility, source, ref, received_at)
         values ($1,$2,$3,$4,false,$5,$6,$7,$8,$9,$10,$11,$12,$13, case when $13::text is null then null else now() end,
           'private',$14,$15, now())
         on conflict (user_id, ref, direction) do nothing`,
        [opts.userId, m.direction, m.amountPaise, m.occurredOn, m.instrument, m.last4, m.channel, m.payeeRaw, m.payeeKey,
          m.matchKeys, m.categoryId, m.status, m.filedBy, m.source, m.ref],
      );
      inserted += res.rowCount ?? 0;
    }
    const close = closingBalance(lines, opts.from);
    if (close) {
      const saved = await query(
        `insert into account_balances (user_id, last4, balance_paise, as_of, source, covered_from)
           select $1, $2, $3, $4, 'statement', $5
           where not exists (select 1 from account_balances where user_id = $1 and last4 = $2 and as_of = $4 and source = 'statement')`,
        [opts.userId, opts.accountLast4, close.balancePaise, close.asOf, close.coveredFrom],
      );
      balanceSaved = (saved.rowCount ?? 0) > 0 ? close : null;
    }
  }
  return { result, stored, inserted, balanceSaved };
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const file = process.argv[2];
  const accountLast4 = arg("--account");
  const email = arg("--user");
  const from = arg("--from");
  const apply = process.argv.includes("--apply");
  if (!file || file.startsWith("--") || !accountLast4 || !/^\d{4}$/.test(accountLast4) || !email) {
    console.error("Usage: npm run money:reconcile -- <statement.txt|.csv|.xlsx> --account NNNN --user <email> [--from YYYY-MM-DD] [--apply]");
    process.exit(2);
  }
  if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new Error("--from must be YYYY-MM-DD.");

  const lines = await readStatement(file);
  if (!lines.length) throw new Error("No statement lines found. Is this an HDFC savings statement?");
  const summary = file.toLowerCase().endsWith(".xlsx") ? null : statementSummary(readFileSync(file, "utf8"));
  if (summary) {
    const sum = (d: string) => lines.filter((l) => l.direction === d).reduce((s, l) => s + l.amountPaise, 0);
    const n = (d: string) => lines.filter((l) => l.direction === d).length;
    const ok = sum("debit") === summary.debitPaise && sum("credit") === summary.creditPaise
      && n("debit") === summary.debitCount && n("credit") === summary.creditCount;
    console.log(ok
      ? `Parse check: ${n("debit")} debits and ${n("credit")} credits match the statement's own totals.`
      : `PARSE MISMATCH: read ${n("debit")} debits (${rupees(sum("debit"))}) and ${n("credit")} credits (${rupees(sum("credit"))}); the statement says ${summary.debitCount} (${rupees(summary.debitPaise)}) and ${summary.creditCount} (${rupees(summary.creditPaise)}).`);
    if (!ok && apply) throw new Error("Refusing to store anything from a statement that didn't parse cleanly.");
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const query: Query = (sql, params) => client.query(sql, params);
  try {
    const user = await query(`select id from auth.users where lower(email) = lower($1)`, [email]);
    if (!user.rows.length) throw new Error(`No Habiteer account with email ${email}.`);
    await query("begin");
    const { result, stored, inserted, balanceSaved } = await runReconcile(query, lines, {
      userId: user.rows[0].id as string, accountLast4, from, apply,
    });
    await query(apply ? "commit" : "rollback");

    const byRef = result.matched.filter((m) => m.by === "ref").length;
    console.log(`Statement: ${lines.length} lines, ${lines[0].date} to ${lines[lines.length - 1].date}.`);
    console.log(`Matched: ${result.matched.length} (${byRef} by UPI reference, ${result.matched.length - byRef} by amount and date).`);
    console.log(`Missed by alerts: ${result.missed.length}.`);
    for (const [month, n] of monthCounts(result.missed.map((i) => lines[i]))) console.log(`  ${month}: ${n}`);
    for (const i of result.missed) {
      const l = lines[i];
      console.log(`  ${l.date}  ${l.direction === "debit" ? "-" : "+"}${rupees(l.amountPaise).padStart(12)}  ${statementPayee(l.narration).slice(0, 48)}`);
    }
    console.log(`Stored on this account but not on the statement: ${result.extra.length}.`);
    for (const id of result.extra) {
      const t = stored.find((x) => x.id === id)!;
      console.log(`  ${t.occurredOn}  ${t.direction === "debit" ? "-" : "+"}${rupees(t.amountPaise).padStart(12)}  ref ${t.ref}`);
    }
    console.log(apply ? `Applied: ${inserted} missed lines stored as source='statement'.` : "Report only: nothing was changed. Add --apply to store the missed lines.");
    if (balanceSaved) console.log(`Known balance saved: ${rupees(balanceSaved.balancePaise)} at the end of ${balanceSaved.day}.`);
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
