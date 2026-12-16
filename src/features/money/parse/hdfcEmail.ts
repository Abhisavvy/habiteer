import { amountToPaise, collapseWhitespace, dateFromDdMmYy } from "./normalize";
import type { ParseResult } from "./types";

const AMT = String.raw`([\d,]+(?:\.\d{1,2})?)`;

/**
 * RuPay credit card on UPI. Matched after whitespace collapses.
 *
 * Gmail's plain text (what the forwarder sends) differs from the rendered
 * email: bold text gains asterisks ("Rs.582.59*", "*debited*"), the date runs
 * into "UPI Transaction..." and the reference runs into "Important Note". So
 * every gap is optional and stray asterisks are allowed around each value.
 * Groups: 1 amount, 2 card last4, 3 UPI ID (masked or not) with any leading asterisks,
 * 4 trailing bold asterisks, 5 date, 6 reference.
 */
const CARD_UPI_EMAIL = new RegExp(
  String.raw`Rs\.?\s*${AMT}\*?\s*has been\s+\*?debited\*?\s+from your\s+\*?RuPay Credit Card \(ending (\d{4})\)\*?\s*` +
    String.raw`Paid to:?\s*(\**[^\s*@]+@[^\s*]+)(\**)\s*Date:?\s*\*?(\d{2}-\d{2}-\d{2})\s*` +
    String.raw`UPI Transaction Reference Number:?\s*(\d+)`,
  "i",
);

/**
 * UPI payment from a savings account. The holder's name follows the UPI ID in
 * brackets and can itself contain brackets, so it runs (lazily) to the ")"
 * that is followed by " on <date>".
 */
const SAVINGS_UPI_DEBIT = new RegExp(
  String.raw`Rs\.?\s*${AMT} is debited from your account ending (\d{4}) towards VPA (\S+) \((.*?)\) ` +
    String.raw`on (\d{2}-\d{2}-\d{2})\. UPI transaction reference no\.?:? (\d+)`,
  "i",
);

/** UPI money received into a savings account. */
const SAVINGS_UPI_CREDIT = new RegExp(
  String.raw`Rs\.?\s*${AMT} has been successfully credited to your HDFC Bank account ending in (\d{4})\. ` +
    String.raw`Transaction Details: a\. Date: (\d{2}-\d{2}-\d{2}) b\. Sender: (.*?) \(VPA: (\S+?)\) ` +
    String.raw`c\. UPI Reference No\.?:? (\d+)`,
  "i",
);

/** UPI transfer to a bank account number. The real email has no space after the date's full stop. */
const ACCOUNT_TRANSFER = new RegExp(
  String.raw`Rs\.?\s*${AMT} has been debited from account (\d{4}) to account \*?(\d{4}) on (\d{2}-\d{2}-\d{2})\.\s?` +
    String.raw`Your UPI transaction reference number is (\d+)`,
  "i",
);

/** HDFC emails that are never alerts: newsletters and card e-statements. */
const NOT_AN_ALERT = [/\bview the newsletter\b/i, /\be-?statement for your\b/i];

/**
 * Removes bold markup from the card alert's UPI ID. A UPI ID never ends in
 * "*", so trailing asterisks are bold closers, and Gmail adds one opener in
 * front for each closer: a real alert shows 9 asterisks rendered and
 * "**********ab1c@ptys*" in plain text. Older alerts (Sept 2026) show the ID
 * unmasked, "*paytmqr1example@ptys*", which leaves the full ID.
 */
function unboldMask(id: string, trailing: string): string {
  const leading = /^\*+/.exec(id)?.[0].length ?? 0;
  return id.slice(Math.min(trailing.length, leading));
}

type Fields = {
  kind: "debit" | "credit"; channel: "upi" | "card_upi"; instrument: "account" | "card";
  last4: string; amount: string; payee: string; ref: string; date: string; evidence: string;
};

/** Turns matched fields into a transaction, or null when the amount or date does not hold up. */
function txn(f: Fields): ParseResult {
  const amountPaise = amountToPaise(f.amount);
  const occurredOn = dateFromDdMmYy(f.date);
  if (amountPaise === null || amountPaise <= 0 || occurredOn === null) return null;
  return {
    kind: f.kind, channel: f.channel, instrument: f.instrument, last4: f.last4,
    amountPaise, payee: f.payee, ref: f.ref, occurredOn, evidence: f.evidence,
  };
}

/**
 * Parses the plain-text body of one HDFC Bank email. Banners, tracking links
 * and footers around the alert are ignored; only the matched text is kept.
 *
 * Payees with a full UPI ID are written "<UPI ID> (<name>)" for both debits
 * and credits, so they key the same way (see payeeKey).
 * @returns a transaction; `ignore` for newsletters and statements; or null for
 *   a format no parser knows yet.
 */
export function parseHdfcEmail(body: string, _receivedAt: string): ParseResult {
  const n = collapseWhitespace(body);

  let m = CARD_UPI_EMAIL.exec(n);
  if (m) {
    return txn({ kind: "debit", channel: "card_upi", instrument: "card", last4: m[2], amount: m[1],
      payee: unboldMask(m[3], m[4]), ref: m[6], date: m[5], evidence: m[0] });
  }
  m = SAVINGS_UPI_DEBIT.exec(n);
  if (m) {
    return txn({ kind: "debit", channel: "upi", instrument: "account", last4: m[2], amount: m[1],
      payee: `${m[3]} (${m[4]})`, ref: m[6], date: m[5], evidence: m[0] });
  }
  m = SAVINGS_UPI_CREDIT.exec(n);
  if (m) {
    return txn({ kind: "credit", channel: "upi", instrument: "account", last4: m[2], amount: m[1],
      payee: `${m[5]} (${m[4]})`, ref: m[6], date: m[3], evidence: m[0] });
  }
  m = ACCOUNT_TRANSFER.exec(n);
  if (m) {
    return txn({ kind: "debit", channel: "upi", instrument: "account", last4: m[2], amount: m[1],
      payee: `account *${m[3]}`, ref: m[5], date: m[4], evidence: m[0] });
  }
  if (NOT_AN_ALERT.some((re) => re.test(n))) return { kind: "ignore", reason: "info" };
  return null;
}
