import {
  amountToPaise,
  collapseWhitespace,
  dateFromDdMm,
  dateFromDdMmYy,
  dateFromDdMmYyyy,
  dateFromDdMonYy,
  dateFromDdMonYyyy,
} from "./normalize";
import type { ParseResult, ParsedTxn } from "./types";

/** A rupee amount as HDFC writes it: "83.00", "1,05,000.00", "234". */
const AMT = String.raw`([\d,]+(?:\.\d{1,2})?)`;

/* Each pattern runs on whitespace-collapsed text, so line breaks and the
 * bank's double spaces inside names never matter. */

const DECLINED = /^UPI Transaction Declined\b/i;
const NOTICE = /\bHDFC Bank will (?:stop|start|discontinue|change)\b/i;
const E_MANDATE = new RegExp(
  String.raw`^E-Mandate!\s*Rs\.?\s*${AMT} will be deducted on (\d{2}/\d{2}/\d{2})(?:,\s*[\d:]+)?\s+For (.+?) mandate\b`,
  "i",
);
const UPI_MANDATE = new RegExp(
  String.raw`^UPI Mandate:\s*Sent Rs\.?\s*${AMT} from HDFC Bank A/c \*?(\d{4}) To (.+?) (\d{2}/\d{2}/\d{2}) Ref (\d+)`,
  "i",
);
const UPI_SENT = new RegExp(
  String.raw`^Sent Rs\.?\s*${AMT} From HDFC Bank A/C \*?(\d{4}) To (.+?) On (\d{2}/\d{2}/\d{2}) Ref (\d+)`,
  "i",
);
const CARD_UPI = new RegExp(
  String.raw`^Txn Rs\.?\s*${AMT} On HDFC Bank Card (\d{4}) At (\S+) by UPI (\d+) On (\d{2}-\d{2})\b`,
  "i",
);
const NEFT_CREDIT = new RegExp(
  String.raw`^Update! INR ${AMT} deposited in HDFC Bank A/c XX(\d{4}) on (\d{2}-[A-Za-z]{3}-\d{2}) for (.+?)\.\s*Avl bal INR ${AMT}`,
  "i",
);
/** "FT-A2AINT01 - 1000000001 - - XXXXXXXXXX0000 - ACME PAYROLL": ref is the 2nd field, payee the last. */
const NEFT_DETAIL = /^\S+ - (\d+) - .* - (.+)$/;
const CARD_REFUND = new RegExp(
  String.raw`^Alert! Rs\.?\s*${AMT} refunded by UPICC-(\d{2}-\d{2}-\d{4})-(\d+) on (\d{2}/[A-Za-z]{3}/\d{4}) & adjusted against HDFC Bank Credit Card (\d{4})`,
  "i",
);

/** Returns the transaction only when every required field parsed and the amount is positive. */
function txn(t: Omit<ParsedTxn, "amountPaise" | "occurredOn"> & { amountPaise: number | null; occurredOn: string | null }): ParsedTxn | null {
  if (t.amountPaise === null || t.amountPaise <= 0 || t.occurredOn === null || !t.ref) return null;
  return { ...t, amountPaise: t.amountPaise, occurredOn: t.occurredOn };
}

/**
 * Parses one HDFC Bank SMS. Recognised alerts carry their matched text as `evidence`.
 * @returns a transaction, an upcoming debit, an ignore verdict, or null for an unknown format.
 */
export function parseHdfcSms(body: string, receivedAt: string): ParseResult {
  const n = collapseWhitespace(body);

  if (DECLINED.test(n)) return { kind: "ignore", reason: "declined" };

  let m = E_MANDATE.exec(n);
  if (m) {
    const amountPaise = amountToPaise(m[1]);
    const dueOn = dateFromDdMmYy(m[2]);
    return amountPaise === null || amountPaise <= 0 || dueOn === null ? null : { kind: "upcoming", amountPaise, payee: m[3], dueOn };
  }

  m = UPI_MANDATE.exec(n);
  if (m) {
    return txn({
      kind: "debit", channel: "upi_mandate", instrument: "account", last4: m[2],
      amountPaise: amountToPaise(m[1]), payee: m[3], ref: m[5], occurredOn: dateFromDdMmYy(m[4]), evidence: m[0],
    });
  }

  m = UPI_SENT.exec(n);
  if (m) {
    return txn({
      kind: "debit", channel: "upi", instrument: "account", last4: m[2],
      amountPaise: amountToPaise(m[1]), payee: m[3], ref: m[5], occurredOn: dateFromDdMmYy(m[4]), evidence: m[0],
    });
  }

  m = CARD_UPI.exec(n);
  if (m) {
    return txn({
      kind: "debit", channel: "card_upi", instrument: "card", last4: m[2],
      amountPaise: amountToPaise(m[1]), payee: m[3], ref: m[4], occurredOn: dateFromDdMm(m[5], receivedAt), evidence: m[0],
    });
  }

  m = NEFT_CREDIT.exec(n);
  if (m) {
    const detail = NEFT_DETAIL.exec(m[4]);
    const amountPaise = amountToPaise(m[1]);
    const occurredOn = dateFromDdMonYy(m[3]);
    const balancePaise = amountToPaise(m[5]);
    if (!detail || balancePaise === null) return null;
    // The 2nd field is not proven unique across months (it may be a batch or
    // remitter ID), so the ref also carries date and amount: next month's
    // salary must never be swallowed as a duplicate of this one.
    const t = txn({
      kind: "credit", channel: "neft", instrument: "account", last4: m[2], amountPaise, payee: detail[2],
      ref: `neft:${detail[1]}:${occurredOn}:${amountPaise}`, occurredOn, evidence: m[0],
    });
    return t && { ...t, balancePaise };
  }

  m = CARD_REFUND.exec(n);
  if (m) {
    const originalOn = dateFromDdMmYyyy(m[2]);
    const amountPaise = amountToPaise(m[1]);
    const occurredOn = dateFromDdMonYyyy(m[4]);
    if (!originalOn) return null;
    // The SMS names the ORIGINAL payment's RRN. Two partial refunds of one
    // payment share it, so the ref adds date and amount to keep both.
    const t = txn({
      kind: "credit", channel: "card_refund", instrument: "card", last4: m[5], amountPaise, payee: "",
      ref: `refund:${m[3]}:${occurredOn}:${amountPaise}`, occurredOn, evidence: m[0],
    });
    return t && { ...t, refundOf: { ref: m[3], on: originalOn } };
  }

  // Checked last, so a payment SMS with a notice appended still parses above.
  if (NOTICE.test(n)) return { kind: "ignore", reason: "info" };

  return null;
}
