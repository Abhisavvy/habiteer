import { monthBounds, shiftMonth } from "@/features/money/ui/insights";

/**
 * Last month, cut at today's day number: all the widgets' pace comparison
 * reads ("this month so far vs last month by the same day"). The background
 * refresh used to download all of last month every 10 minutes (review
 * follow-ups). A shorter month ends at its own last day.
 */
export function prevMonthWindow(today: string): { start: string; end: string } {
  const prev = monthBounds(shiftMonth(today.slice(0, 7), -1));
  const day = Math.min(Number(today.slice(8, 10)), prev.days);
  return { start: prev.start, end: `${prev.start.slice(0, 8)}${String(day).padStart(2, "0")}` };
}
