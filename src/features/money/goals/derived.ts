/**
 * Money goals maths (PLAN-goals.md): how a budget is doing this month, where a
 * savings goal stands, and what a budget pledge pays. Pure. The budget-pledge
 * payouts reuse the habit-pledge maths, so both pay identically.
 */
import {
  BUDGET_PACE_SLACK_PCT, BUDGET_PLEDGE_LAST_START_DAY, BUDGET_WARN_PCT, SAVINGS_MILESTONES,
} from "@/features/gamification/constants";
import { checkpointPayoutTotal, completionBonus } from "@/features/goals/derived";

export type BudgetState = "ok" | "warn" | "over";

/** What a budget covers: `categoryId`, or `instrument` 'card' (every card payment), or neither (all spending). */
export type BudgetScope = { categoryId: string | null; instrument?: string | null };

/** The overall cap: no category and no card. A card budget has no category either. */
export function isCapBudget(b: BudgetScope): boolean {
  return b.categoryId === null && !b.instrument;
}

/** A budget's label in lists: its category's name, "On the card", or "All spending". */
export function budgetLabel(b: BudgetScope, categoryName: (id: string) => string): string {
  if (b.instrument === "card") return "On the card";
  return b.categoryId ? categoryName(b.categoryId) : "All spending";
}

/** The Money tab's Total budget card: every category budget added up. */
export type BudgetTotals = {
  /** Sum of the category budgets' amounts. */
  budgetedPaise: number;
  /** Spending in the budgeted categories (each category once). */
  spentInPaise: number;
  /** The month's spending that no category budget covers, unsorted included; never negative. */
  outsidePaise: number;
  usedPct: number;
  pacePct: number;
  state: BudgetState;
  /** How many category budgets went into the total. */
  budgets: number;
};

/**
 * Adds up the category budgets (fn_budget_status rows) against what was spent
 * in them, and what was spent outside any of them. The overall budget
 * (categoryId null) stays out: the Spent card shows it, and so does a card budget,
 * whose purchases already count in their categories. A category with two
 * budgets counts its spending once. Null with no category budgets.
 */
export function budgetTotals(
  rows: { categoryId: string | null; instrument?: string | null; amountPaise: number; spentPaise: number }[],
  spentAllPaise: number,
  day: number,
  daysInMonth: number,
): BudgetTotals | null {
  const cat = rows.filter((r) => r.categoryId !== null);
  if (cat.length === 0) return null;
  const budgetedPaise = cat.reduce((sum, r) => sum + r.amountPaise, 0);
  const seen = new Map<string, number>();
  for (const r of cat) if (!seen.has(r.categoryId!)) seen.set(r.categoryId!, r.spentPaise);
  const spentInPaise = [...seen.values()].reduce((sum, v) => sum + v, 0);
  return {
    budgetedPaise,
    spentInPaise,
    outsidePaise: Math.max(0, spentAllPaise - spentInPaise),
    ...budgetPace({ spentPaise: spentInPaise, amountPaise: budgetedPaise, day, daysInMonth }),
    budgets: cat.length,
  };
}

/**
 * A budget's month so far. `usedPct` is spending as a share of the amount,
 * `pacePct` the share of the month gone. "warn" from BUDGET_WARN_PCT used, or
 * when spending runs ahead of the pace by more than BUDGET_PACE_SLACK_PCT of
 * the amount; "over" past the amount. For a past month, pass day = daysInMonth.
 */
export function budgetPace(b: { spentPaise: number; amountPaise: number; day: number; daysInMonth: number }): {
  usedPct: number;
  pacePct: number;
  state: BudgetState;
} {
  const spent = Math.max(0, b.spentPaise);
  const usedPct = Math.round((spent * 100) / b.amountPaise);
  const pacePct = Math.round((b.day * 100) / b.daysInMonth);
  const paceLimit = (b.amountPaise * b.day) / b.daysInMonth + (b.amountPaise * BUDGET_PACE_SLACK_PCT) / 100;
  const state: BudgetState = spent > b.amountPaise ? "over" : usedPct >= BUDGET_WARN_PCT || spent > paceLimit ? "warn" : "ok";
  return { usedPct, pacePct, state };
}

const DAY_MS = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/** Behind means more than this many points under the straight line from start to target date. */
const BEHIND_SLACK_PCT = 5;

/**
 * Where a savings goal stands: the share saved (one decimal, at most 100),
 * what is left, months left counting this one (at least 1), what that needs
 * per month (rounded up), and the share a straight line says should be saved
 * by today.
 */
export function savingsPlan(g: { savedPaise: number; targetPaise: number; startsOn: string; targetOn: string; today: string }): {
  pct: number;
  remainingPaise: number;
  monthsLeft: number;
  perMonthPaise: number;
  expectedPct: number;
  state: "done" | "on_track" | "behind";
} {
  const saved = Math.max(0, g.savedPaise);
  const pct = Math.min(100, Math.floor((saved * 1000) / g.targetPaise) / 10);
  const remainingPaise = Math.max(0, g.targetPaise - saved);
  const [ty, tm] = g.today.split("-").map(Number);
  const [gy, gm] = g.targetOn.split("-").map(Number);
  const monthsLeft = Math.max(1, (gy - ty) * 12 + (gm - tm) + 1);
  const total = days(g.startsOn, g.targetOn) + 1;
  const expectedPct = Math.min(100, Math.max(0, Math.round((days(g.startsOn, g.today) * 100) / total)));
  const state = saved >= g.targetPaise ? "done" : pct + BEHIND_SLACK_PCT < expectedPct ? "behind" : "on_track";
  return { pct, remainingPaise, monthsLeft, perMonthPaise: Math.ceil(remainingPaise / monthsLeft), expectedPct, state };
}

/** How many savings milestones (25/50/75/100%) a share has reached. */
export function milestonesReached(pct: number): number {
  return SAVINGS_MILESTONES.filter((m) => pct >= m.pct).length;
}

/** Months ("2026-12") a budget pledge can start on: this one until the 7th, and next month. */
export function pledgeMonths(today: string): string[] {
  const [y, m, d] = today.split("-").map(Number);
  const next = new Date(Date.UTC(y, m, 1));
  const nextMonth = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`;
  return d <= BUDGET_PLEDGE_LAST_START_DAY ? [today.slice(0, 7), nextMonth] : [nextMonth];
}

/** What a budget pledge stake pays: per week on pace, the rest at month end, the bonus, and the best case. */
export function pledgePreview(stake: number): { perWeek: number; atMonthEnd: number; bonus: number; best: number } {
  const perWeek = checkpointPayoutTotal(stake, 1);
  const bonus = completionBonus(stake);
  return { perWeek, atMonthEnd: stake - checkpointPayoutTotal(stake, 3), bonus, best: stake + bonus };
}
