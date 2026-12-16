import { addDays, type ISODate } from "@/features/gamification/dates";

/** PostgREST returns at most this many rows per request. */
export const PAGE_ROWS = 1000;

/**
 * How far back completions are loaded. Covers a year of streaks plus the
 * month and quest views. Level and XP come from the server's total (fn_wallet),
 * not from summing these rows.
 */
export const COMPLETIONS_WINDOW_DAYS = 400;

/** The first day of the completions window ending today. */
export function completionsWindowStart(today: ISODate, days: number = COMPLETIONS_WINDOW_DAYS): ISODate {
  return addDays(today, -days);
}

/**
 * Reads every row of an ordered query, a page at a time. A single request
 * stops silently at PAGE_ROWS, which is how balances, levels and "done today"
 * used to go wrong once an account passed 1,000 rows.
 */
export async function fetchAllPages<T>(fetchPage: (from: number, to: number) => Promise<T[]>, pageSize: number = PAGE_ROWS): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = await fetchPage(from, from + pageSize - 1);
    out.push(...page);
    if (page.length < pageSize) return out;
  }
}
