/**
 * Money tuning constants (PLAN-money.md). Single source of truth: the ingest
 * Edge Function bundles these, and the SQL that enforces them takes them as
 * parameters rather than hard-coding a second copy.
 */

/** Messages one forwarder token may post per rolling hour before getting 429. */
export const INGEST_RATE_LIMIT_PER_HOUR = 120;

/** Days raw bank text (unparsed messages, transactions.raw_body) is kept for re-parsing. */
export const RAW_RETENTION_DAYS = 30;

/** Request bounds. An HDFC alert email's plain text is a few thousand characters. */
export const MAX_BODY_CHARS = 20_000;
export const MAX_SENDER_CHARS = 200;

/** Income categories the sort card offers in one tap until you have them (PLAN-income.md). */
export const INCOME_SUGGESTIONS = ["Salary", "Interest", "Cashback", "Money back"] as const;
