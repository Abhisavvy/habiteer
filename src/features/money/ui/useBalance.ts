import { useKnownBalancesQuery, useRangeQuery } from "./useMoney";
import { balanceAt, dayBefore, endOfDayIST, istDay, lastDayOf, moneyToday, monthEnds, settledBalance } from "./balance";
import { shiftMonth } from "./insights";
import { PAGE_ROWS } from "@/lib/query/limits";

/** fetchRange's row cap: a range that hits it may be missing older payments. */
const RANGE_CAP = PAGE_ROWS;

/**
 * The bank balance (PLAN-balance.md), read from the same payments the Money
 * tab uses. `month` (YYYY-MM, past) adds that month's closing balance;
 * `history` adds the closing balances of that many past months. One range
 * query covers everything asked for.
 */
export function useBankBalance(opts: { month?: string; history?: number } = {}) {
  const knownQ = useKnownBalancesQuery();
  const knowns = knownQ.data ?? [];
  const latest = knowns[0] ?? null;
  const todayIST = moneyToday();
  const thisMonth = todayIST.slice(0, 7);
  // Only months a known balance can reach (forward from it, or back to its
  // covered day), so the fetch stays small as months pass.
  const reach = knowns.map((k) => k.coveredFrom ?? istDay(k.asOf)).sort()[0];
  const reachable = (mo: string) => reach !== undefined && lastDayOf(mo) >= dayBefore(reach);
  const pastMonth = opts.month && opts.month < thisMonth && reachable(opts.month) ? opts.month : null;
  const months = Array.from({ length: opts.history ?? 0 }, (_, i) => shiftMonth(thisMonth, i - (opts.history ?? 0))).filter(reachable);

  // Payments from the earliest day any answer needs: the latest known
  // balance's day, the earliest month end asked for, and the known balance a
  // month end would run forward from.
  let from = latest ? istDay(latest.asOf) : todayIST;
  const earliestEnd = [pastMonth, months[0]].filter((m): m is string => !!m).map(lastDayOf).sort()[0];
  if (earliestEnd) {
    if (earliestEnd < from) from = earliestEnd;
    const before = knowns.find((k) => istDay(k.asOf) <= earliestEnd);
    if (before && istDay(before.asOf) < from) from = istDay(before.asOf);
  }
  const rowsQ = useRangeQuery(from, todayIST);
  const rows = rowsQ.data ?? [];
  // Month ends need every payment loaded too: until then, and after an error, there is no figure.
  const complete = rowsQ.isSuccess && rows.length < RANGE_CAP;

  return {
    balance: settledBalance(latest, rowsQ.data, rowsQ.isSuccess),
    monthEnd: pastMonth && complete ? balanceAt(knowns, rows, endOfDayIST(lastDayOf(pastMonth))) : null,
    monthEnds: complete ? monthEnds(knowns, rows, months) : [],
    history: knowns,
    todayIST,
    isLoading: knownQ.isLoading || (latest !== null && rowsQ.isLoading),
    error: knownQ.error ?? rowsQ.error ?? null,
  };
}
