/**
 * Text, amount and date helpers for bank messages. Pure and dependency-free.
 * Every date helper returns an ISO calendar date (YYYY-MM-DD) or null.
 */

const MS_PER_DAY = 86_400_000;
/** IST is UTC+05:30 all year (no daylight saving). */
const IST_OFFSET_MS = 330 * 60_000;

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

/** Collapses every run of whitespace (spaces, tabs, line breaks) to one space and trims the ends. */
export function collapseWhitespace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/**
 * Converts a rupee amount string to integer paise.
 * Accepts lakh or thousand commas and 0–2 decimals ("1,05,000.00", "234", "300.14", "1.5").
 * Uses integer string arithmetic only, so no floating-point rounding can creep in.
 * @returns paise, or null when the string is not a plain non-negative amount.
 */
export function amountToPaise(raw: string): number | null {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw.replace(/,/g, ""));
  if (!m) return null;
  const paise = (m[2] ?? "").padEnd(2, "0");
  return Number(m[1]) * 100 + Number(paise);
}

/** Builds YYYY-MM-DD, or null when the day does not exist (31 Feb, month 13). */
function isoDate(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

/** The IST calendar date of an ISO timestamp, or null if it does not parse. */
export function istDateOf(iso: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** "02/09/26" or "12-12-26" (two-digit year, read as 20yy). */
export function dateFromDdMmYy(s: string): string | null {
  const m = /^(\d{2})[/-](\d{2})[/-](\d{2})$/.exec(s);
  return m ? isoDate(2000 + Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

/** "30-NOV-26". */
export function dateFromDdMonYy(s: string): string | null {
  const m = /^(\d{2})[/-]([A-Za-z]{3})[/-](\d{2})$/.exec(s);
  const month = m ? MONTHS[m[2].toUpperCase()] : undefined;
  return m && month ? isoDate(2000 + Number(m[3]), month, Number(m[1])) : null;
}

/** "05/DEC/2026". */
export function dateFromDdMonYyyy(s: string): string | null {
  const m = /^(\d{2})[/-]([A-Za-z]{3})[/-](\d{4})$/.exec(s);
  const month = m ? MONTHS[m[2].toUpperCase()] : undefined;
  return m && month ? isoDate(Number(m[3]), month, Number(m[1])) : null;
}

/** "04-12-2026". */
export function dateFromDdMmYyyy(s: string): string | null {
  const m = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(s);
  return m ? isoDate(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

/**
 * "23-08" with no year, as HDFC card SMS send it.
 * The year comes from the IST receive date. A date more than one day AFTER the
 * receive date must belong to the previous year (a "31-12" received on 1 Jan).
 * The one-day allowance absorbs clock skew between the bank and the phone.
 */
export function dateFromDdMm(s: string, receivedAt: string): string | null {
  const m = /^(\d{2})[/-](\d{2})$/.exec(s);
  const received = istDateOf(receivedAt);
  if (!m || !received) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(received.slice(0, 4));
  const latestAllowed = new Date(Date.parse(received) + MS_PER_DAY).toISOString().slice(0, 10);
  const sameYear = isoDate(year, month, day);
  if (sameYear && sameYear <= latestAllowed) return sameYear;
  return isoDate(year - 1, month, day);
}
