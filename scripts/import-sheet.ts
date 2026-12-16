/**
 * One-time import of the old Google-Sheets expense tracker into the money
 * ledger (PLAN-money.md §8). The workbook stays OUTSIDE the repo.
 *
 *   npm run import:sheet -- <file.xlsx> --map "Name=email,Name2=email2" --until 2026-09-01           # dry run
 *   npm run import:sheet -- <file.xlsx> --map "Name=email" --until 2026-09-01 --apply                # writes it
 *   options: --transfer "Credit Card"  --saving "SIP"   (comma-separated category names)
 *
 * --map  Each row goes to the account of the person in its "Paid By" column.
 *        Rows from payers not in the map are skipped and counted, so a person
 *        without an account yet can be imported later by re-running with them
 *        added. Budgets go to the first person in the map.
 * --until  Rows on or after this date are skipped (required with --apply).
 *        Set it to the start of the bank-alert history (the Gmail backfill
 *        window), or the same payment lands twice: sheet refs never match
 *        bank refs.
 *
 * Rows become source='sheet', status 'confirmed' (or 'transfer' for card-bill
 * categories), date_approx = true: some sheet dates were entered forwarded,
 * so these rows never feed a baseline. Each row's ref is a stable hash, so
 * re-running the import changes nothing.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { Client } from "pg";

export type SheetExpense = { date: Date | null; category: string; description: string; amount: number | null; paidBy: string };
export type SheetBudget = { name: string; amount: number | null; type: string; category: string };
export type SheetCategory = { name: string; color: string };
export type SheetData = { expenses: SheetExpense[]; budgets: SheetBudget[]; categories: SheetCategory[] };

export type ImportOptions = {
  transferCategories: string[];
  savingCategories: string[];
  /** YYYY-MM-DD, exclusive. Rows on or after it are skipped. */
  until?: string;
  /** Payer names to keep (case-insensitive). Absent means every payer. */
  payers?: string[];
};

export type PlannedCategory = { name: string; color: string; kind: "expense" | "saving" | "transfer" };
export type PlannedBudget = { name: string; categoryName: string; amountPaise: number; kind: "fixed" | "variable" };
export type PlannedTxn = {
  ref: string;
  occurredOn: string;
  categoryName: string;
  amountPaise: number;
  note: string;
  paidByLabel: string;
  status: "confirmed" | "transfer";
};
export type ImportPlan = {
  categories: PlannedCategory[];
  budgets: PlannedBudget[];
  transactions: PlannedTxn[];
  skipped: { sheet: "Expenses" | "Budgets"; row: number; reason: string }[];
};

export const DEFAULT_OPTIONS: ImportOptions = { transferCategories: ["Credit Card"], savingCategories: ["SIP"] };

const clean = (s: unknown): string => (typeof s === "string" ? s.trim() : s == null ? "" : String(s).trim());
const lower = (s: string) => s.toLowerCase();

/** Rupees (a spreadsheet number) to integer paise, or null when not a positive amount. */
function toPaise(amount: number | null): number | null {
  if (amount === null || !Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100);
}

/** Spreadsheet dates arrive as UTC-midnight Date objects; read their UTC calendar date. */
function toIsoDate(d: Date | null): string | null {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/**
 * Turns the workbook into rows to write. Pure and deterministic: the same
 * workbook always yields the same refs, and two identical rows (two equal
 * coffees on one day) get distinct refs from their occurrence number.
 */
export function planImport(data: SheetData, opts: ImportOptions = DEFAULT_OPTIONS): ImportPlan {
  const transfer = new Set(opts.transferCategories.map(lower));
  const saving = new Set(opts.savingCategories.map(lower));
  const kindOf = (name: string): PlannedCategory["kind"] =>
    transfer.has(lower(name)) ? "transfer" : saving.has(lower(name)) ? "saving" : "expense";

  const categories = new Map<string, PlannedCategory>();
  const addCategory = (name: string, color = "#808080") => {
    if (name && !categories.has(lower(name))) categories.set(lower(name), { name, color, kind: kindOf(name) });
  };
  for (const c of data.categories) addCategory(clean(c.name), clean(c.color) || "#808080");

  const skipped: ImportPlan["skipped"] = [];

  const budgets: PlannedBudget[] = [];
  data.budgets.forEach((b, i) => {
    const row = i + 2; // header is row 1
    const name = clean(b.name);
    const category = clean(b.category);
    const type = lower(clean(b.type));
    const amountPaise = toPaise(b.amount);
    if (!name && !category && b.amount === null) return; // blank row
    if (!name || !category) return void skipped.push({ sheet: "Budgets", row, reason: "missing name or category" });
    if (amountPaise === null) return void skipped.push({ sheet: "Budgets", row, reason: "amount is not positive" });
    if (type !== "fixed" && type !== "variable") return void skipped.push({ sheet: "Budgets", row, reason: `unknown type "${b.type}"` });
    addCategory(category);
    budgets.push({ name, categoryName: categories.get(lower(category))!.name, amountPaise, kind: type });
  });

  const payers = opts.payers ? new Set(opts.payers.map(lower)) : null;
  const transactions: PlannedTxn[] = [];
  const seen = new Map<string, number>();
  data.expenses.forEach((e, i) => {
    const row = i + 2;
    const occurredOn = toIsoDate(e.date);
    const category = clean(e.category);
    const amountPaise = toPaise(e.amount);
    if (!occurredOn) return void skipped.push({ sheet: "Expenses", row, reason: "missing or invalid date" });
    if (!category) return void skipped.push({ sheet: "Expenses", row, reason: "missing category" });
    if (amountPaise === null) return void skipped.push({ sheet: "Expenses", row, reason: "amount is not positive" });
    if (opts.until && occurredOn >= opts.until) return void skipped.push({ sheet: "Expenses", row, reason: `on or after ${opts.until}` });
    const paidByLabel = clean(e.paidBy);
    if (payers && !payers.has(lower(paidByLabel))) {
      return void skipped.push({ sheet: "Expenses", row, reason: `payer "${paidByLabel}" not in --map` });
    }
    addCategory(category);
    const planned = categories.get(lower(category))!;
    const note = clean(e.description);
    const identity = [occurredOn, lower(planned.name), note, amountPaise, paidByLabel].join("|");
    const occurrence = (seen.get(identity) ?? 0) + 1;
    seen.set(identity, occurrence);
    const ref = "sheet:" + createHash("sha256").update(`${identity}|${occurrence}`).digest("hex").slice(0, 24);
    transactions.push({
      ref, occurredOn, categoryName: planned.name, amountPaise, note, paidByLabel,
      status: planned.kind === "transfer" ? "transfer" : "confirmed",
    });
  });

  return { categories: [...categories.values()], budgets, transactions, skipped };
}

/** Reads the Expenses, Budgets and Categories tabs. Header row 1; columns as the old tracker wrote them. */
export async function readWorkbook(path: string): Promise<SheetData> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);

  const rows = (tab: string): unknown[][] => {
    const ws = wb.getWorksheet(tab);
    if (!ws) throw new Error(`The workbook has no "${tab}" tab.`);
    const out: unknown[][] = [];
    ws.eachRow({ includeEmpty: true }, (r, n) => {
      if (n === 1) return;
      const vals = (r.values as unknown[]).slice(1).map((v) =>
        // Formula cells come back as { formula, result }.
        v && typeof v === "object" && !(v instanceof Date) && "result" in (v as object) ? (v as { result: unknown }).result : v,
      );
      out.push(vals);
    });
    return out;
  };
  const num = (v: unknown): number | null => (typeof v === "number" ? v : v == null || v === "" ? null : Number(v));

  return {
    expenses: rows("Expenses").map(([date, category, description, amount, paidBy]) => ({
      date: date instanceof Date ? date : null,
      category: clean(category),
      description: clean(description),
      amount: num(amount),
      paidBy: clean(paidBy),
    })),
    budgets: rows("Budgets").map(([name, amount, type, category]) => ({
      name: clean(name), amount: num(amount), type: clean(type), category: clean(category),
    })),
    categories: rows("Categories")
      .map(([name, color]) => ({ name: clean(name), color: clean(color) }))
      .filter((c) => c.name),
  };
}

/** Parses `--map "Alex=a@example.com, Sam=s@example.com"` into lower-cased name -> email. */
export function parseMap(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const pair of text.split(",").map((p) => p.trim()).filter(Boolean)) {
    const m = /^([^=]+)=\s*(\S+@\S+)$/.exec(pair);
    if (!m) throw new Error(`Use Name=email pairs, e.g. "Alex=you@example.com". Got "${pair}".`);
    map.set(lower(m[1].trim()), m[2]);
  }
  return map;
}

/**
 * Writes the plan in one database transaction, idempotently. Every person gets
 * their own copy of the categories their rows use (money is personal in P1a).
 * Budgets go to `budgetOwnerId`.
 */
async function applyPlan(
  plan: ImportPlan,
  userIdByPayer: Map<string, string>,
  budgetOwnerId: string,
  client: Client,
): Promise<{ inserted: number }> {
  await client.query("begin");
  try {
    const categoryIds = new Map<string, string>(); // `${userId}|${lower(name)}` -> id
    const categoryId = async (userId: string, name: string): Promise<string> => {
      const key = `${userId}|${lower(name)}`;
      const cached = categoryIds.get(key);
      if (cached) return cached;
      const c = plan.categories.find((x) => lower(x.name) === lower(name))!;
      const found = await client.query(`select id from categories where user_id = $1 and lower(name) = lower($2)`, [userId, c.name]);
      const id = found.rows[0]?.id
        ?? (await client.query(
          `insert into categories (user_id, name, color, kind) values ($1, $2, $3, $4) returning id`,
          [userId, c.name, c.color, c.kind],
        )).rows[0].id;
      categoryIds.set(key, id);
      return id;
    };

    for (const b of plan.budgets) {
      const found = await client.query(`select 1 from budgets where user_id = $1 and lower(name) = lower($2)`, [budgetOwnerId, b.name]);
      if (found.rowCount) continue;
      await client.query(
        `insert into budgets (user_id, category_id, name, amount_paise, kind) values ($1, $2, $3, $4, $5)`,
        [budgetOwnerId, await categoryId(budgetOwnerId, b.categoryName), b.name, b.amountPaise, b.kind],
      );
    }
    let inserted = 0;
    for (const t of plan.transactions) {
      const userId = userIdByPayer.get(lower(t.paidByLabel));
      if (!userId) throw new Error(`No account mapped for payer "${t.paidByLabel}".`);
      const res = await client.query(
        `insert into transactions
           (user_id, direction, amount_paise, occurred_on, date_approx, instrument, channel, category_id,
            status, visibility, source, ref, note, paid_by_label)
         values ($1, 'debit', $2, $3, true, 'unknown', 'sheet', $4, $5, 'private', 'sheet', $6, $7, $8)
         on conflict (user_id, ref, direction) do nothing`,
        [userId, t.amountPaise, t.occurredOn, await categoryId(userId, t.categoryName), t.status, t.ref, t.note || null, t.paidByLabel || null],
      );
      inserted += res.rowCount ?? 0;
    }
    await client.query("commit");
    return { inserted };
  } catch (err) {
    await client.query("rollback");
    throw err;
  }
}

/** Human summary for the dry run. Prints totals, never individual rows. */
export function summarize(plan: ImportPlan): string {
  const rupees = (p: number) => `₹${(p / 100).toLocaleString("en-IN")}`;
  const byCat = new Map<string, { n: number; paise: number; status: string }>();
  for (const t of plan.transactions) {
    const cur = byCat.get(t.categoryName) ?? { n: 0, paise: 0, status: t.status };
    byCat.set(t.categoryName, { n: cur.n + 1, paise: cur.paise + t.amountPaise, status: t.status });
  }
  const lines = [
    `Categories: ${plan.categories.length} (${plan.categories.filter((c) => c.kind !== "expense").map((c) => `${c.name}=${c.kind}`).join(", ") || "all expense"})`,
    `Budgets: ${plan.budgets.length}`,
    ...plan.budgets.map((b) => `  ${b.name} -> ${b.categoryName}, ${rupees(b.amountPaise)}/month, ${b.kind}`),
    `Transactions: ${plan.transactions.length}, dated approximately, never used for a baseline`,
    ...[...new Set(plan.transactions.map((t) => t.paidByLabel))].map(
      (p) => `  paid by ${p || "(blank)"}: ${plan.transactions.filter((t) => t.paidByLabel === p).length} rows`,
    ),
    ...[...byCat.entries()].sort((a, b) => b[1].paise - a[1].paise)
      .map(([name, v]) => `  ${name}: ${v.n} rows, ${rupees(v.paise)}${v.status === "transfer" ? " (transfer, not spending)" : ""}`),
    `Skipped: ${plan.skipped.length}`,
    ...plan.skipped.map((s) => `  ${s.sheet} row ${s.row}: ${s.reason}`),
  ];
  return lines.join("\n");
}

function argValue(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a, i) => !a.startsWith("--") && !(args[i - 1] ?? "").startsWith("--"));
  const mapArg = argValue(args, "--map");
  const until = argValue(args, "--until");
  const apply = args.includes("--apply");
  if (!file || !mapArg) {
    console.error('Usage: npm run import:sheet -- <file.xlsx> --map "Name=email,..." --until YYYY-MM-DD [--apply] [--transfer "Credit Card"] [--saving "SIP"]');
    process.exit(1);
  }
  if (until !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new Error("--until must be YYYY-MM-DD.");
  if (apply && !until) throw new Error("--apply needs --until, or payments in both the sheet and the bank alerts count twice.");

  const map = parseMap(mapArg);
  const list = (v: string | undefined, d: string[]) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : d);
  const opts: ImportOptions = {
    transferCategories: list(argValue(args, "--transfer"), DEFAULT_OPTIONS.transferCategories),
    savingCategories: list(argValue(args, "--saving"), DEFAULT_OPTIONS.savingCategories),
    until,
    payers: [...map.keys()],
  };

  const plan = planImport(await readWorkbook(file), opts);
  console.log(summarize(plan));
  if (!apply) {
    console.log("\nDry run. Nothing was written. Re-run with --apply to import.");
    return;
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const userIdByPayer = new Map<string, string>();
    for (const [name, email] of map) {
      const user = await client.query(`select id from auth.users where lower(email) = lower($1)`, [email]);
      if (!user.rowCount) throw new Error(`No Habiteer account with email ${email} (for "${name}").`);
      userIdByPayer.set(name, user.rows[0].id);
    }
    const budgetOwnerId = userIdByPayer.get([...map.keys()][0])!;
    const { inserted } = await applyPlan(plan, userIdByPayer, budgetOwnerId, client);
    console.log(`\nImported ${inserted} new transaction(s). ${plan.transactions.length - inserted} were already there.`);
  } finally {
    await client.end();
  }
}

// Run only as a CLI (tsx), not when a test imports planImport.
if (typeof require !== "undefined" && require.main === module) {
  main().catch((err) => {
    console.error("FAILED:", err.message);
    process.exit(1);
  });
}
