/**
 * Proves the alert capture is complete: every statement line is matched to a
 * stored payment, or listed as missed. Pure; the script loads and writes.
 */
import { upiRef, type StatementLine } from "./hdfcStatement";

/** The stored payment fields matching needs. */
export type StoredTxn = {
  id: string;
  ref: string;
  direction: "debit" | "credit";
  amountPaise: number;
  occurredOn: string;
  instrument: string;
  last4: string | null;
};

export type Match = { line: number; txnId: string; by: "ref" | "amount" };

export type Reconciliation = {
  matched: Match[];
  /** Indexes of statement lines with no stored payment: missed by alerts. */
  missed: number[];
  /** Stored payments on this account, inside the statement's dates, that no line matched. */
  extra: string[];
};

/** Days between two IST dates ("2026-09-16"). */
const dayGap = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

/** Alert dates and statement dates can differ by a day around midnight and on bank holidays. */
const DATE_SLACK_DAYS = 1;

/**
 * Matches statement lines to stored payments in two passes:
 *   1. by UPI reference and direction, whatever the date;
 *   2. the rest by amount, direction and date within ±1 day, on this account
 *      (instrument "account" with this last4, or no last4), closest date first.
 * Each stored payment matches at most one line. Reference matches run first,
 * so an amount match never takes a payment that a reference identifies.
 */
export function reconcile(lines: StatementLine[], stored: StoredTxn[], accountLast4: string): Reconciliation {
  const onAccount = stored.filter((t) => t.instrument === "account" && (t.last4 === null || t.last4 === accountLast4));
  const used = new Set<string>();
  const lineTxn = new Map<number, Match>();

  lines.forEach((l, i) => {
    const ref = upiRef(l.narration, l.ref);
    if (!ref) return;
    const t = stored.find((x) => !used.has(x.id) && x.ref === ref && x.direction === l.direction);
    if (!t) return;
    used.add(t.id);
    lineTxn.set(i, { line: i, txnId: t.id, by: "ref" });
  });

  lines.forEach((l, i) => {
    if (lineTxn.has(i)) return;
    const fits = onAccount
      .filter((t) => !used.has(t.id) && t.direction === l.direction && t.amountPaise === l.amountPaise)
      .filter((t) => dayGap(t.occurredOn, l.date) <= DATE_SLACK_DAYS)
      .sort((a, b) => dayGap(a.occurredOn, l.date) - dayGap(b.occurredOn, l.date));
    if (!fits.length) return;
    used.add(fits[0].id);
    lineTxn.set(i, { line: i, txnId: fits[0].id, by: "amount" });
  });

  const dates = lines.map((l) => l.date).sort();
  const [from, to] = [dates[0], dates[dates.length - 1]];
  return {
    matched: [...lineTxn.values()].sort((a, b) => a.line - b.line),
    missed: lines.map((_, i) => i).filter((i) => !lineTxn.has(i)),
    extra: lines.length
      ? onAccount.filter((t) => !used.has(t.id) && t.occurredOn >= from && t.occurredOn <= to).map((t) => t.id)
      : [],
  };
}
