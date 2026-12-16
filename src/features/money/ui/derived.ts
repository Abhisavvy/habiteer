/**
 * Pure helpers for the money screens (P1b). No imports from the app, so they
 * are tested in isolation.
 */
import { INCOME_SUGGESTIONS } from "../constants";

export type Category = { id: string; name: string; color: string; kind: "expense" | "fixed" | "saving" | "income" | "transfer" };
export type Budget = { categoryId: string; amountPaise: number };

/**
 * The payment screen's "remember for this payee" default. On for a payment
 * still in the inbox. Off when re-filing a sorted one: there, remembering
 * moves the payee's rule, Undo doesn't move it back, and later payments from
 * that payee would be filed the new way without anyone noticing.
 */
export function rememberByDefault(status: Txn["status"]): boolean {
  return status === "inbox";
}
export type Txn = {
  id: string;
  direction: "debit" | "credit";
  amountPaise: number;
  occurredOn: string;
  payeeRaw: string;
  payeeKey: string;
  status: "inbox" | "confirmed" | "transfer" | "ignored";
  categoryId: string | null;
  filedBy: "hand" | "rule" | null;
  filedAt: string | null;
  createdAt: string;
  source: string;
};

/**
 * "₹1,05,000" or "₹436.95": Indian grouping, paise only when non-zero.
 * `whole` rounds to the nearest rupee, for totals on the Money tab.
 */
export function formatRupees(paise: number, opts: { whole?: boolean } = {}): string {
  // whole: dashboard totals round to the nearest rupee (half up, by size), so ₹78,420.69 reads ₹78,421.
  const abs = opts.whole ? Math.round(Math.abs(paise) / 100) * 100 : Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const rest = abs % 100;
  const s = String(rupees);
  const last3 = s.slice(-3);
  const head = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  const grouped = head ? `${head},${last3}` : last3;
  return `${paise < 0 ? "-" : ""}₹${grouped}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}

const VPA_WITH_NAME = /^(\**[^\s@*()]+@[^\s()]+)\s+\((.*)\)$/; // full or masked ID, then the holder's name
const MASKED = /^\*+([^*@\s]+@\S+)$/;

/** A readable payee: the holder's name when known, a short tail for masked IDs. */
export function payeeLabel(payeeRaw: string): { name: string; detail: string } {
  const p = payeeRaw.trim();
  if (!p) return { name: "Unknown payee", detail: "" };
  const named = VPA_WITH_NAME.exec(p);
  if (named) return { name: named[2], detail: named[1] };
  const masked = MASKED.exec(p);
  if (masked) return { name: `…${masked[1]}`, detail: "card UPI, name hidden by the bank" };
  return { name: p, detail: "" };
}

/**
 * The categories a payment can be filed into. Transfer categories never
 * appear (transfers have their own button). Income only takes money coming
 * in, so a debit never sees it and a credit sees it first; a credit can still
 * go into a spending category, as a refund.
 */
export function categoriesFor(direction: "debit" | "credit", categories: Category[]): Category[] {
  const outgoing = categories.filter((c) => c.kind !== "transfer" && c.kind !== "income");
  return direction === "debit" ? outgoing : [...categories.filter((c) => c.kind === "income"), ...outgoing];
}

/** Most used first, then by name. */
const byUse = (txns: Pick<Txn, "categoryId">[]) => {
  const uses = new Map<string, number>();
  for (const t of txns) if (t.categoryId) uses.set(t.categoryId, (uses.get(t.categoryId) ?? 0) + 1);
  return (a: Category, b: Category) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) || a.name.localeCompare(b.name);
};

/**
 * The sort card's buttons for one payment. A debit gets its most used
 * spending and saving categories as big buttons. A credit gets its income
 * categories as big buttons, spending categories under More (a refund), and
 * one-tap suggestions for the common income categories it doesn't have yet.
 */
export function sortChoices(
  direction: "debit" | "credit",
  categories: Category[],
  recent: Pick<Txn, "categoryId">[],
  n: number,
): { top: Category[]; rest: Category[]; suggestions: string[] } {
  const order = byUse(recent);
  const outgoing = categoriesFor("debit", categories).sort(order);
  if (direction === "debit") return { top: outgoing.slice(0, n), rest: outgoing.slice(n), suggestions: [] };
  const income = categories.filter((c) => c.kind === "income").sort(order);
  const have = new Set(income.map((c) => c.name.trim().toLowerCase()));
  return {
    top: income.slice(0, n),
    rest: [...income.slice(n), ...outgoing],
    suggestions: INCOME_SUGGESTIONS.filter((s) => !have.has(s.toLowerCase())),
  };
}

/** The categories to offer first: most used, then the rest by name. Transfer categories never appear; transfers have their own button. */
export function topCategories(categories: Category[], txns: Txn[], n: number): Category[] {
  const uses = new Map<string, number>();
  for (const t of txns) if (t.categoryId) uses.set(t.categoryId, (uses.get(t.categoryId) ?? 0) + 1);
  return categories
    .filter((c) => c.kind !== "transfer")
    .sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) || a.name.localeCompare(b.name))
    .slice(0, n);
}

export type MonthRow = { categoryId: string; name: string; spentPaise: number; budgetPaise: number };

/**
 * Sorted spending this month per spending category (expense or fixed), with
 * its monthly budget. Refunds filed into a category reduce it; savings and
 * transfers are not spending.
 * `unsortedPaise` is what still sits in the inbox, so the total is honest.
 */
export function monthSummary(
  txns: Txn[],
  categories: Category[],
  budgets: Budget[],
  monthStart: string,
): { rows: MonthRow[]; totalPaise: number; unsortedPaise: number } {
  const spending = new Map(categories.filter((c) => c.kind === "expense" || c.kind === "fixed").map((c) => [c.id, c]));
  const spent = new Map<string, number>();
  let unsorted = 0;
  for (const t of txns) {
    if (t.occurredOn < monthStart) continue;
    if (t.status === "inbox") {
      if (t.direction === "debit") unsorted += t.amountPaise;
    } else if (t.status === "confirmed" && t.categoryId && spending.has(t.categoryId)) {
      // A credit filed into a spending category is a refund: it reduces that category.
      const signed = t.direction === "debit" ? t.amountPaise : -t.amountPaise;
      spent.set(t.categoryId, (spent.get(t.categoryId) ?? 0) + signed);
    }
  }
  const budgetOf = (id: string) => budgets.filter((b) => b.categoryId === id).reduce((s, b) => s + b.amountPaise, 0);
  const rows = [...spent.entries()]
    .map(([id, paise]) => ({ categoryId: id, name: spending.get(id)!.name, spentPaise: paise, budgetPaise: budgetOf(id) }))
    .sort((a, b) => b.spentPaise - a.spentPaise);
  return { rows, totalPaise: rows.reduce((s, r) => s + r.spentPaise, 0), unsortedPaise: unsorted };
}

/**
 * Payments a payee rule filed since a date: from the sort screen (filed_by
 * 'rule'), or at arrival (a bank alert that never sat in the inbox).
 */
export function rulesFiledSince(txns: Txn[], since: string): number {
  return txns.filter((t) => {
    if (t.filedBy === "rule") return (t.filedAt ?? "") >= since;
    return t.filedBy === null && t.status !== "inbox" && t.categoryId !== null && (t.source === "sms" || t.source === "email") && t.createdAt >= since;
  }).length;
}

/** The fields payee ordering needs. `matchKeys` are the identity keys (most specific first). */
export type Keyed = { id: string; occurredOn: string; payeeKey: string; matchKeys?: string[] | null };

/** A payment's identity keys, or its payee key for rows stored before identity keys. Empty when it has neither. */
const keysOf = (t: Keyed): string[] => (t.matchKeys?.length ? t.matchKeys : t.payeeKey ? [t.payeeKey] : []);

const shares = (a: Keyed, b: Keyed): boolean => {
  const kb = keysOf(b);
  return keysOf(a).some((k) => kb.includes(k));
};

/**
 * How many payments one "Always file here" tap on `t` files: those sharing
 * any identity key with it, itself included. Mirrors fn_file_transaction,
 * which files inbox rows whose keys overlap the tapped row's keys. A credit's
 * rule only files credits; a debit's also files the payee's refunds.
 */
export function filesWith<T extends Keyed & { direction?: "debit" | "credit" }>(t: T, all: T[]): number {
  if (!keysOf(t).length) return 1;
  const pool = t.direction === "credit" ? all.filter((x) => x.direction === "credit") : all;
  return pool.filter((x) => x.id === t.id || shares(t, x)).length;
}

/**
 * Groups payments into payees: two payments join one group when they share an
 * identity key, directly or through another payment. A payment with no keys
 * is a group of its own. Groups keep the input order of their members.
 */
export function groupByPayee<T extends Keyed>(rows: T[]): T[][] {
  // Union-find over keys; a keyless payment gets a key of its own.
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)!)!);
      x = parent.get(x)!;
    }
    return x;
  };
  const ownKeys = (t: T) => (keysOf(t).length ? keysOf(t) : [`id:${t.id}`]);
  for (const t of rows) {
    const ks = ownKeys(t);
    for (const k of ks) if (!parent.has(k)) parent.set(k, k);
    for (const k of ks.slice(1)) parent.set(find(k), find(ks[0]));
  }
  const groups = new Map<string, T[]>();
  for (const t of rows) {
    const g = find(ownKeys(t)[0]);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(t);
  }
  return [...groups.values()];
}

/**
 * Orders the inbox so each tap files the most: payees with the most payments
 * first (see groupByPayee). Ties between groups go to the newest payment.
 * Inside a group, the payment that files the most in one tap leads, then the
 * newest.
 */
export function sortByPayee<T extends Keyed>(rows: T[]): T[] {
  const newest = (ts: T[]) => ts.reduce((m, t) => (t.occurredOn > m ? t.occurredOn : m), "");
  const byNewest = (a: T, b: T) => b.occurredOn.localeCompare(a.occurredOn);
  return groupByPayee(rows)
    .map((members) => {
      const reach = new Map(members.map((t) => [t.id, filesWith(t, members)]));
      return [...members].sort((a, b) => reach.get(b.id)! - reach.get(a.id)! || byNewest(a, b));
    })
    .sort((a, b) => b.length - a.length || newest(b).localeCompare(newest(a)))
    .flat();
}
