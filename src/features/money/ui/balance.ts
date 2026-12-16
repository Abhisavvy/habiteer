/**
 * The bank balance (PLAN-balance.md): the last known balance plus every payment
 * on that account after it. Pure, so the Money tab and the Balance screen read
 * the same number.
 */

/** A balance the bank confirmed at a moment: a statement's closing balance, or one you typed in. */
export type KnownBalance = {
  last4: string;
  balancePaise: number;
  /** When it was true (ISO). */
  asOf: string;
  source: "statement" | "you" | "sms";
  /** What Habiteer worked out at that moment; the difference is what it hadn't seen. */
  expectedPaise: number | null;
  /**
   * The day from which every payment on the account is stored (a statement
   * check sets it). The balance can run back from here to that day, so past
   * month ends are known. Null: forward only.
   */
  coveredFrom: string | null;
};

/** The parts of a payment the balance needs. */
export type BalanceTxn = {
  id: string;
  direction: "debit" | "credit";
  amountPaise: number;
  instrument: string;
  last4: string | null;
  occurredOn: string;
  receivedAt?: string | null;
  status: string;
  source: string;
};

/** The last second of a day in India (IST is UTC+5:30), as ISO: a statement's day closes then. */
export function endOfDayIST(day: string): string {
  return new Date(`${day}T23:59:59+05:30`).toISOString();
}

/** Sources whose `receivedAt` is the bank alert's own time. */
const ALERT_SOURCES = new Set(["email", "sms"]);

/**
 * When a payment moved money: an alert's time, or the end of its day in India
 * for every other row. A statement row's `receivedAt` is when the statement
 * check imported it, days later, so it can't be used. A statement's closing
 * balance is dated the same end-of-day way, so its own rows are never counted twice.
 */
export function momentOf(t: BalanceTxn): string {
  return t.receivedAt && ALERT_SOURCES.has(t.source) ? new Date(t.receivedAt).toISOString() : endOfDayIST(t.occurredOn);
}

export type AccountBalance<T extends BalanceTxn = BalanceTxn> = {
  balancePaise: number;
  inPaise: number;
  outPaise: number;
  /** The payments after the known balance, latest first. */
  since: T[];
  known: KnownBalance;
};

/**
 * The balance now: `known` plus every payment on its account after its moment.
 * Every status counts, since a transfer or a "not spending" payment still moves
 * money. Card, cash and other accounts' payments don't touch this account. A
 * payment with no account digits is taken to be this account's (the only one
 * alerts come from). Null with no known balance.
 */
export function accountBalance<T extends BalanceTxn>(known: KnownBalance | null, txns: T[]): AccountBalance<T> | null {
  if (!known) return null;
  const after = new Date(known.asOf).getTime();
  const since = txns
    .filter((t) => t.instrument === "account" && (t.last4 === null || t.last4 === known.last4))
    .filter((t) => new Date(momentOf(t)).getTime() > after)
    .sort((a, b) => momentOf(b).localeCompare(momentOf(a)));
  const inPaise = since.filter((t) => t.direction === "credit").reduce((s, t) => s + t.amountPaise, 0);
  const outPaise = since.filter((t) => t.direction === "debit").reduce((s, t) => s + t.amountPaise, 0);
  return { balancePaise: known.balancePaise + inPaise - outPaise, inPaise, outPaise, since, known };
}

/** This account's payments with a moment in (after, upTo], signed: money in positive. */
function netFlow(txns: BalanceTxn[], last4: string, after: string, upTo: string): number {
  const lo = new Date(after).getTime();
  const hi = new Date(upTo).getTime();
  return txns
    .filter((t) => t.instrument === "account" && (t.last4 === null || t.last4 === last4))
    .filter((t) => {
      const ms = new Date(momentOf(t)).getTime();
      return ms > lo && ms <= hi;
    })
    .reduce((sum, t) => sum + (t.direction === "credit" ? t.amountPaise : -t.amountPaise), 0);
}

/** The day before a YYYY-MM-DD day. */
export function dayBefore(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

/**
 * The balance at moment `at`. Runs forward from the latest known balance at or
 * before it. Failing that, runs back from the earliest later known balance
 * whose stored payments are complete back to `at` (see `coveredFrom`). Null
 * when neither works. The account is the latest known balance's.
 */
export function balanceAt(knowns: KnownBalance[], txns: BalanceTxn[], at: string): { balancePaise: number; known: KnownBalance } | null {
  if (!knowns.length) return null;
  const last4 = [...knowns].sort((a, b) => b.asOf.localeCompare(a.asOf))[0].last4;
  const mine = knowns.filter((k) => k.last4 === last4);
  const atMs = new Date(at).getTime();
  const before = mine.filter((k) => new Date(k.asOf).getTime() <= atMs).sort((a, b) => b.asOf.localeCompare(a.asOf))[0];
  if (before) return { balancePaise: before.balancePaise + netFlow(txns, last4, before.asOf, at), known: before };
  const after = mine
    .filter((k) => k.coveredFrom !== null && atMs >= new Date(endOfDayIST(dayBefore(k.coveredFrom))).getTime())
    .sort((a, b) => a.asOf.localeCompare(b.asOf))[0];
  if (after) return { balancePaise: after.balancePaise - netFlow(txns, last4, at, after.asOf), known: after };
  return null;
}

/** The last day of a YYYY-MM month. */
export function lastDayOf(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export type MonthEnd = { month: string; endPaise: number; changePaise: number | null };

/**
 * The balance at the end of each month (YYYY-MM, oldest first), and how far it
 * moved from the month before. Months it can't work out are left out.
 */
export function monthEnds(knowns: KnownBalance[], txns: BalanceTxn[], months: string[]): MonthEnd[] {
  const out: MonthEnd[] = [];
  let prev: { month: string; endPaise: number } | null = null;
  for (let i = 0; i < months.length; i++) {
    const b = balanceAt(knowns, txns, endOfDayIST(lastDayOf(months[i])));
    if (!b) {
      prev = null;
      continue;
    }
    const follows = prev !== null && prev.month === months[i - 1];
    out.push({ month: months[i], endPaise: b.balancePaise, changePaise: follows ? b.balancePaise - prev!.endPaise : null });
    prev = { month: months[i], endPaise: b.balancePaise };
  }
  return out;
}

const IST_MS = 330 * 60_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The day in India (YYYY-MM-DD) that a moment falls on. */
export function istDay(iso: string): string {
  return new Date(new Date(iso).getTime() + IST_MS).toISOString().slice(0, 10);
}

/**
 * Today for money, in India time: the day payments are stamped with and the
 * server's money_today() uses. Habits keep their UTC `today()`
 * (trackables/today.ts), because completions are stamped in UTC.
 */
export function moneyToday(now: Date = new Date()): string {
  return istDay(now.toISOString());
}

/**
 * The bank balance, but only once the payments since the known balance have
 * loaded. While they load, or after they fail, the known balance alone would
 * be a wrong figure, and saving "My bank shows this" against it would store a
 * false difference.
 */
export function settledBalance<T extends BalanceTxn>(known: KnownBalance | null, txns: T[] | undefined, loaded: boolean): AccountBalance<T> | null {
  return loaded && txns ? accountBalance(known, txns) : null;
}

/** "the end of 30 Nov" for a statement; "today, 7:12 pm" or "16 Dec, 7:12 pm" otherwise, in Indian time. */
export function asOfLabel(k: KnownBalance, todayStr: string): string {
  const day = istDay(k.asOf);
  const dayLabel = `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
  if (k.source === "statement") return `the end of ${dayLabel}`;
  const ist = new Date(new Date(k.asOf).getTime() + IST_MS);
  const h = ist.getUTCHours();
  const time = `${h % 12 === 0 ? 12 : h % 12}:${String(ist.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
  return `${day === todayStr ? "today" : dayLabel}, ${time}`;
}

/** What a typed balance shows Habiteer had missed: bank minus expected (negative = money left unseen). Null without an expectation. */
export function correction(k: KnownBalance): number | null {
  return k.expectedPaise === null ? null : k.balancePaise - k.expectedPaise;
}
