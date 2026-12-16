/**
 * Money dashboard maths (PLAN-money-insights.md §5). Pure; one month of
 * payments at a time, so it runs on the phone.
 *
 * What counts as spending:
 * - transfers and payments marked "not spending" (ignored) never count;
 * - an unsorted debit counts as spending, and is also reported as unsorted;
 * - a debit in an expense or fixed category is spending, in a saving category it is saved;
 * - a credit filed into an expense or fixed category is a refund and reduces spending;
 * - any other credit is money received: an income category, savings coming back, or a credit not sorted yet.
 */
import { groupByPayee, payeeLabel, type Category, type Keyed } from "./derived";

export type InsightTxn = Keyed & {
  direction: "debit" | "credit";
  amountPaise: number;
  status: "inbox" | "confirmed" | "transfer" | "ignored";
  categoryId: string | null;
  payeeRaw: string;
  instrument: string;
  last4: string | null;
  channel: string;
  source: string;
  note?: string | null;
  /** When the bank's alert was sent; orders payments within a day. */
  receivedAt?: string | null;
  /** When the payment reached Habiteer; the fallback when the alert has no time. */
  createdAt?: string;
};

/** A payment's time of day for ordering: the alert's time, else when it arrived. */
/**
 * A payment's time of day, for ordering within its day: the alert's time, or
 * when a manual payment was added. A statement row has none (its import time
 * is days late), so it sorts last in its day.
 */
const timeOf = (t: InsightTxn): string =>
  t.source === "statement" || t.source === "sheet" ? "" : t.source === "manual" ? t.createdAt ?? "" : t.receivedAt ?? t.createdAt ?? "";

/** Latest first: newest day first, then the latest payment within a day. Returns a new array. */
export function latestFirst<T extends InsightTxn>(rows: T[]): T[] {
  return [...rows].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || timeOf(b).localeCompare(timeOf(a)));
}

export type Counted = { spent: number; received: number; saved: number; unsorted: number };

/** "2026-12" → its first and last day and its length. */
export function monthBounds(month: string): { start: string; end: string; days: number } {
  const [y, m] = month.split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(days).padStart(2, "0")}`, days };
}

/** "2026-12" plus `delta` months. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Category kind by id, built once per categories array (review follow-ups): classify runs for every payment, many times a render. */
const kindIndex = new WeakMap<Category[], Map<string, Category["kind"]>>();
function kindOf(categories: Category[], id: string): Category["kind"] | undefined {
  let index = kindIndex.get(categories);
  if (!index) {
    index = new Map(categories.map((c) => [c.id, c.kind]));
    kindIndex.set(categories, index);
  }
  return index.get(id);
}

/** What one payment adds to each total (see the file comment). */
export function classify(t: InsightTxn, categories: Category[]): Counted {
  const none = { spent: 0, received: 0, saved: 0, unsorted: 0 };
  if (t.status === "transfer" || t.status === "ignored") return none;
  const kind = t.categoryId ? kindOf(categories, t.categoryId) : undefined;
  const spending = kind === "expense" || kind === "fixed";
  if (t.direction === "debit") {
    if (t.status === "inbox") return { ...none, spent: t.amountPaise, unsorted: t.amountPaise };
    if (kind === "saving") return { ...none, saved: t.amountPaise };
    return spending ? { ...none, spent: t.amountPaise } : none;
  }
  return t.status === "confirmed" && spending ? { ...none, spent: -t.amountPaise } : { ...none, received: t.amountPaise };
}

/** One line of the Money tab's "Money in" list. */
export type MoneyInRow = {
  /** A category id, or "unsorted", "refunds" or "other". */
  key: string;
  name: string;
  kind: "income" | "other" | "unsorted" | "refund";
  paise: number;
  payments: number;
};

/**
 * Where the month's money came from: each income category, then other
 * credits (savings coming back), then credits not sorted yet, all of which
 * make up the received total; refunds last, since they already came off
 * spending. Biggest first within each group.
 */
export function receivedByCategory(rows: InsightTxn[], categories: Category[]): MoneyInRow[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const acc = new Map<string, MoneyInRow>();
  const add = (key: string, name: string, kind: MoneyInRow["kind"], paise: number) => {
    const r = acc.get(key) ?? { key, name, kind, paise: 0, payments: 0 };
    r.paise += paise;
    r.payments++;
    acc.set(key, r);
  };
  for (const t of rows) {
    if (t.direction !== "credit" || t.status === "transfer" || t.status === "ignored") continue;
    if (t.status === "inbox") {
      add("unsorted", "Not sorted yet", "unsorted", t.amountPaise);
      continue;
    }
    const c = t.categoryId ? byId.get(t.categoryId) : undefined;
    if (c?.kind === "expense" || c?.kind === "fixed") add("refunds", "Refunds", "refund", t.amountPaise);
    else if (c) add(c.id, c.name, c.kind === "income" ? "income" : "other", t.amountPaise);
    else add("other", "Other money in", "other", t.amountPaise);
  }
  const rank = { income: 0, other: 1, unsorted: 2, refund: 3 };
  return [...acc.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || b.paise - a.paise);
}

/** The Money tab's "On your card" box: card payments only, counted like the rest of the tab. */
export type CardSpend = {
  /** Net card spending: unsorted debits plus spending categories, less refunds. */
  spentPaise: number;
  /** The part of spentPaise not sorted yet. */
  unsortedPaise: number;
  /** Card payments that count towards spending (or come off it, as refunds). */
  payments: number;
  /** Sorted card spending per spending category, net of refunds, biggest first. */
  byCategory: { categoryId: string; name: string; paise: number }[];
  /** Last four digits of each card seen, sorted. */
  cards: string[];
};

/**
 * Card payments for the "On your card" box. A card purchase keeps its real
 * category (Food, Travel…); this is the same money seen by how it was paid,
 * so it is never added to spending a second time. Uses classify(), so
 * transfers, "not spending", savings and money received stay out.
 */
export function cardSpend(rows: InsightTxn[], categories: Category[]): CardSpend {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const perCat = new Map<string, number>();
  const cards = new Set<string>();
  const out: CardSpend = { spentPaise: 0, unsortedPaise: 0, payments: 0, byCategory: [], cards: [] };
  for (const t of rows) {
    if (t.instrument !== "card") continue;
    if (t.last4) cards.add(t.last4);
    const c = classify(t, categories);
    if (c.spent === 0) continue;
    out.spentPaise += c.spent;
    out.unsortedPaise += c.unsorted;
    out.payments++;
    if (t.status === "confirmed" && t.categoryId) perCat.set(t.categoryId, (perCat.get(t.categoryId) ?? 0) + c.spent);
  }
  out.byCategory = [...perCat.entries()]
    .map(([categoryId, paise]) => ({ categoryId, name: byId.get(categoryId)?.name ?? "", paise }))
    .sort((a, b) => b.paise - a.paise);
  out.cards = [...cards].sort();
  return out;
}

/** Totals for a set of payments (one month, usually). */
export function monthTotals(rows: InsightTxn[], categories: Category[]): Counted & { payments: number } {
  const out = { spent: 0, received: 0, saved: 0, unsorted: 0, payments: rows.length };
  for (const t of rows) {
    const c = classify(t, categories);
    out.spent += c.spent;
    out.received += c.received;
    out.saved += c.saved;
    out.unsorted += c.unsorted;
  }
  return out;
}

/**
 * Spending this month up to `day`, against last month up to the same day
 * (or its last day, if it is shorter). `changePct` is rounded, and null when
 * last month had no spending by then.
 */
export function paceVsLastMonth(
  rows: InsightTxn[],
  prevRows: InsightTxn[],
  categories: Category[],
  day: number,
): { thisPaise: number; lastPaise: number; changePct: number | null } {
  const upTo = (rs: InsightTxn[], d: number) =>
    rs.filter((t) => Number(t.occurredOn.slice(8, 10)) <= d).reduce((s, t) => s + classify(t, categories).spent, 0);
  const prevDays = prevRows.length ? monthBounds(prevRows[0].occurredOn.slice(0, 7)).days : day;
  const thisPaise = upTo(rows, day);
  const lastPaise = upTo(prevRows, Math.min(day, prevDays));
  return { thisPaise, lastPaise, changePct: lastPaise > 0 ? Math.round(((thisPaise - lastPaise) / lastPaise) * 100) : null };
}

/** Spending per day of `month`, index 0 = the 1st. */
export function dailySpend(rows: InsightTxn[], month: string, categories: Category[]): number[] {
  const days = new Array(monthBounds(month).days).fill(0);
  for (const t of rows) {
    if (!t.occurredOn.startsWith(month)) continue;
    days[Number(t.occurredOn.slice(8, 10)) - 1] += classify(t, categories).spent;
  }
  return days;
}

export type PayeeTotal = { name: string; spentPaise: number; payments: number; ids: string[] };

/**
 * The payees you spent most on, joining every form of one payee (card, account,
 * other QR codes, SMS name). The name comes from a payment that carries the
 * holder's name, when one does.
 */
export function topPayees(rows: InsightTxn[], categories: Category[], n: number): PayeeTotal[] {
  const spending = rows.filter((t) => classify(t, categories).spent !== 0);
  return groupByPayee(spending)
    .map((g) => {
      const named = g.find((t) => /\(.+\)\s*$/.test(t.payeeRaw)) ?? g[0];
      return {
        name: payeeLabel(named.payeeRaw).name,
        spentPaise: g.reduce((s, t) => s + classify(t, categories).spent, 0),
        payments: g.filter((t) => classify(t, categories).spent > 0).length,
        ids: g.map((t) => t.id),
      };
    })
    .filter((p) => p.spentPaise > 0)
    .sort((a, b) => b.spentPaise - a.spentPaise)
    .slice(0, n);
}

/** Spending payments at or over `thresholdPaise`, latest first. */
export function bigPayments<T extends InsightTxn>(rows: T[], categories: Category[], thresholdPaise: number): T[] {
  return latestFirst(rows.filter((t) => classify(t, categories).spent >= thresholdPaise));
}

export type PaymentFilter = {
  query?: string;
  day?: string;
  /** A category id, or "unsorted" for the inbox. */
  categoryId?: string;
  instrument?: string;
  source?: string;
};

/** The all-payments list: search payee and note, filter, newest first. */
export function filterPayments<T extends InsightTxn>(rows: T[], f: PaymentFilter): T[] {
  const q = f.query?.trim().toLowerCase() ?? "";
  return rows
    .filter((t) => !q || `${t.payeeRaw} ${payeeLabel(t.payeeRaw).name} ${t.note ?? ""}`.toLowerCase().includes(q))
    .filter((t) => !f.day || t.occurredOn === f.day)
    .filter((t) => !f.categoryId || (f.categoryId === "unsorted" ? t.status === "inbox" : t.categoryId === f.categoryId))
    .filter((t) => !f.instrument || t.instrument === f.instrument)
    .filter((t) => !f.source || t.source === f.source)
    // Newest day first, and the latest payment first within a day.
    .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || timeOf(b).localeCompare(timeOf(a)));
}

/** How many category chips the payments list shows before a "+N more" chip. */
export const CATEGORY_CHIP_LIMIT = 5;

export type CategoryChips = {
  /** The category chips to draw, most payments first. */
  shown: Category[];
  /** How many used categories sit behind the "+N more" chip. */
  hidden: number;
  /** True when there are enough categories to need a more/less toggle. */
  collapsible: boolean;
};

/**
 * The category chips on the payments list: every category used in `rows`,
 * most payments first (ties keep the categories' own order). Collapsed, it
 * shows the top `limit`, plus the selected category if it isn't among them,
 * so the active filter is never hidden. Expanded, it shows them all in the
 * same order, so the top chips stay put when the list opens. It never hides
 * a single category: a "+1 more" chip takes the same room as the chip itself.
 */
export function categoryChips(
  rows: InsightTxn[],
  categories: Category[],
  o: { expanded: boolean; selectedId?: string; limit?: number },
): CategoryChips {
  const limit = o.limit ?? CATEGORY_CHIP_LIMIT;
  const counts = new Map<string, number>();
  for (const t of rows) if (t.categoryId) counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1);
  const used = categories
    .map((c, i) => ({ c, i, n: counts.get(c.id) ?? 0 }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((x) => x.c);
  const collapsible = used.length > limit + 1;
  if (o.expanded || !collapsible) return { shown: used, hidden: 0, collapsible };
  const top = used.slice(0, limit);
  const selected = used.find((c) => c.id === o.selectedId);
  const shown = selected && !top.includes(selected) ? [...top, selected] : top;
  return { shown, hidden: used.length - shown.length, collapsible };
}
