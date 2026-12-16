/**
 * Plain-language descriptions of a payment for the detail screen and lists:
 * when it happened, what paid for it, and where the record came from.
 * Pure: no Intl, because Hermes' time-zone support varies by build.
 */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** India Standard Time is UTC+5:30 all year. */
const IST_OFFSET_MS = 330 * 60_000;

/** "2026-12-16" → "Wed 16 Dec", with the year when it is not `todayStr`'s year. */
export function formatDay(day: string, todayStr: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const year = day.slice(0, 4) === todayStr.slice(0, 4) ? "" : ` ${y}`;
  return `${weekday} ${d} ${MONTHS[m - 1]}${year}`;
}

/**
 * When a payment happened. Bank alerts arrive within a minute or so of the
 * payment, so their arrival time stands in for the payment time, shown in
 * IST. When the alert arrived on another day than the payment's date, or
 * there was no alert (statement, cash, old sheet), only the date is shown.
 */
export function formatWhen(
  t: { source: string; occurredOn: string; receivedAt: string | null },
  todayStr: string,
): string {
  const day = formatDay(t.occurredOn, todayStr);
  if ((t.source !== "sms" && t.source !== "email") || !t.receivedAt) return day;
  const ms = Date.parse(t.receivedAt);
  if (Number.isNaN(ms)) return day;
  const ist = new Date(ms + IST_OFFSET_MS);
  if (ist.toISOString().slice(0, 10) !== t.occurredOn) return day;
  const h = ist.getUTCHours();
  const min = String(ist.getUTCMinutes()).padStart(2, "0");
  return `${day}, ${h % 12 === 0 ? 12 : h % 12}:${min} ${h < 12 ? "am" : "pm"}`;
}

const HOW: Record<string, string> = {
  upi: "UPI",
  card_upi: "UPI",
  upi_mandate: "UPI autopay",
  neft: "bank transfer",
  card_refund: "card refund",
};

/** Which card or account paid, and how: "Card ending 8765 · UPI". */
export function paidFrom(t: { instrument: string; last4: string | null; channel: string }): string {
  const how = HOW[t.channel];
  const what =
    t.instrument === "card" ? `Card ending ${t.last4 ?? "?"}`
      : t.instrument === "account" ? `Account ending ${t.last4 ?? "?"}`
        : t.instrument === "cash" ? "Cash"
          : "Not recorded";
  return how && (t.instrument === "card" || t.instrument === "account") ? `${what} · ${how}` : what;
}

const SOURCES: Record<string, string> = {
  email: "HDFC email alert",
  sms: "HDFC SMS",
  statement: "Bank statement",
  manual: "Added by you",
  sheet: "Old expense sheet",
};

/** Where the record came from, in words. */
export function sourceLabel(source: string): string {
  return SOURCES[source] ?? source;
}

/**
 * The amount box: "1,05,000.5" or "₹99.99" → paise. Null for anything that
 * is not a positive amount with at most two decimals.
 */
export function parseRupeesInput(text: string): number | null {
  const s = text.replace(/[₹,\s]/g, "");
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const paise = Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
  return paise > 0 ? paise : null;
}

/** "2026-12-31" plus `n` days. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** A real calendar date from 2020 up to tomorrow, as the server allows. */
export function validDay(day: string, todayStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  if (addDays(day, 0) !== day) return false; // 2026-02-30 rolls over, so it is not a real date
  return day >= "2020-01-01" && day <= addDays(todayStr, 1);
}

/** "2026-12" → "Dec 2026", or "Dec" with `short`. */
export function formatMonth(month: string, form: "long" | "short" = "long"): string {
  const name = MONTHS[Number(month.slice(5, 7)) - 1];
  return form === "short" ? name : `${name} ${month.slice(0, 4)}`;
}
