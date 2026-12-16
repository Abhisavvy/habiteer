/**
 * Data for the Money and Food home-screen widgets (PLAN-widgets.md). Two small
 * snapshots, stored next to the habit snapshot, built by pure functions here
 * from either the app's live queries (useWidgetSync) or a background fetch
 * on Android's widget update (lifeData.ts). Same builder either way, so the
 * widget reads the same numbers as the Money tab.
 */
import { QUESTS } from "@/features/gamification/constants";
import { weekStart } from "@/features/gamification/dates";
import { questStatus } from "@/features/quests/derived";
import { budgetPace, isCapBudget, type BudgetState } from "@/features/money/goals/derived";
import { cardSpend, monthBounds, monthTotals, paceVsLastMonth, shiftMonth, type InsightTxn } from "@/features/money/ui/insights";
import type { Category } from "@/features/money/ui/derived";
import { formatMonth } from "@/features/money/ui/describe";
import { displayName, formatAmount, type Grocery } from "@/features/recipes/groceries";

/** One budget as a bar: spent against its amount, and how far through the month we are. */
export type BudgetBar = { spentPaise: number; amountPaise: number; usedPct: number; pacePct: number; state: BudgetState };

export type MoneyWidgetSnapshot = {
  /** When this was built (ISO). */
  asOf: string;
  /** "2026-12". */
  month: string;
  /** Payments waiting in the Sort inbox. */
  toSort: number;
  /** This week's Sort the Loot quest, or null when it isn't running. */
  sortQuest: { progress: number; goal: number; reward: number; claimed: boolean } | null;
  /** Spending this month so far, counted like the Money tab. */
  spentPaise: number;
  /** "41% less than by 16 Nov", or null when last month had nothing by then. */
  paceLine: string | null;
  /** True when spending is behind last month (good), false when ahead, null with no line. */
  paceDown: boolean | null;
  /** The overall monthly budget, if one is set. */
  cap: BudgetBar | null;
  /** The card part of spentPaise (not extra). */
  cardPaise: number;
  /** The budget most at risk this month (a category or the card), for Budget watch. */
  watch: (BudgetBar & { name: string }) | null;
};

/** Everything buildMoneySnapshot reads. `budgets` is fn_budget_status's rows: a category, the card, or the overall budget. */
export type MoneyInput = {
  today: string;
  now: string;
  rows: InsightTxn[];
  prevRows: InsightTxn[];
  categories: Category[];
  budgets: { name: string; categoryId: string | null; instrument?: string | null; amountPaise: number; spentPaise: number }[];
  toSort: number;
  inboxClearDays: string[];
  questClaims: { questId: string; week: string }[];
};

const STATE_RANK: Record<BudgetState, number> = { over: 2, warn: 1, ok: 0 };

/** Builds the money widgets' snapshot for the current month. Pure. */
export function buildMoneySnapshot(d: MoneyInput): MoneyWidgetSnapshot {
  const month = d.today.slice(0, 7);
  const b = monthBounds(month);
  const day = Number(d.today.slice(8, 10));
  const prevMonth = shiftMonth(month, -1);

  const pace = paceVsLastMonth(d.rows, d.prevRows, d.categories, day);
  const when = `by ${Math.min(day, monthBounds(prevMonth).days)} ${formatMonth(prevMonth, "short")}`;
  const paceLine =
    pace.changePct === null
      ? null
      : pace.changePct === 0
        ? `Same as ${when}`
        : `${Math.abs(pace.changePct)}% ${pace.changePct > 0 ? "more" : "less"} than ${when}`;

  const bar = (spentPaise: number, amountPaise: number): BudgetBar => ({
    spentPaise,
    amountPaise,
    ...budgetPace({ spentPaise, amountPaise, day, daysInMonth: b.days }),
  });
  const capRow = d.budgets.find((x) => isCapBudget(x) && x.amountPaise > 0);
  // Most at risk: over beats warn beats ok; then the furthest ahead of the month's pace.
  const watch =
    d.budgets
      .filter((x) => !isCapBudget(x) && x.amountPaise > 0)
      .map((x) => ({ name: x.name, ...bar(x.spentPaise, x.amountPaise) }))
      .sort((p, q) => STATE_RANK[q.state] - STATE_RANK[p.state] || q.usedPct - q.pacePct - (p.usedPct - p.pacePct))[0] ?? null;

  const quest = QUESTS.find((q) => q.id === "sort_the_loot");
  const qs = quest ? questStatus(quest, [], d.today, d.inboxClearDays) : null;
  const week = weekStart(d.today);

  return {
    asOf: d.now,
    month,
    toSort: d.toSort,
    sortQuest:
      quest && qs?.active
        ? { progress: qs.progress, goal: qs.goal, reward: quest.reward, claimed: d.questClaims.some((c) => c.questId === quest.id && c.week === week) }
        : null,
    spentPaise: monthTotals(d.rows, d.categories).spent,
    paceLine,
    paceDown: pace.changePct === null ? null : pace.changePct <= 0,
    cap: capRow ? bar(capRow.spentPaise, capRow.amountPaise) : null,
    cardPaise: cardSpend(d.rows, d.categories).spentPaise,
    watch,
  };
}

export type PantryWidgetSnapshot = {
  asOf: string;
  /** In-stock items by name, capitalised for display. */
  items: { id: string; name: string; amount: string }[];
  /** All in-stock items, even past the rows the widget can fit. */
  total: number;
};

/** Builds the Pantry widget's snapshot: in-stock items, A to Z. Pure. */
export function buildPantrySnapshot(groceries: Grocery[], now: string): PantryWidgetSnapshot {
  const items = groceries
    .filter((g) => g.inStock)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
    .map((g) => ({ id: g.id, name: displayName(g.name), amount: formatAmount(g.quantity, g.unit) }));
  return { asOf: now, items, total: items.length };
}

/** The widget's optimistic ✕: the item leaves the list before the server confirms. */
export function ranOutLocally(s: PantryWidgetSnapshot, id: string): PantryWidgetSnapshot {
  const items = s.items.filter((i) => i.id !== id);
  return { ...s, items, total: s.total - (s.items.length - items.length) };
}

// PantryWidget.tsx's chrome around the rows: header (~30dp), Cook button
// (~34dp), body padding (12 + 12) and the gaps between them, rounded up.
const PANTRY_CHROME_DP = 100;
const PANTRY_ROW_DP = 28;
const PANTRY_MAX_ROWS = 8;

/** How many pantry rows fit a widget this tall, between 1 and 8. No scrolling on widgets. */
export function pantryRowsForHeight(heightDp: number): number {
  return Math.max(1, Math.min(PANTRY_MAX_ROWS, Math.floor((heightDp - PANTRY_CHROME_DP) / PANTRY_ROW_DP)));
}

const STALE_MS = 45 * 60_000;
const REFETCH_MS = 10 * 60_000;

/** "as of 4:30 pm" once the data is 45 minutes old, in the phone's local time; null while fresh. */
export function staleLabel(asOf: string, now: string): string | null {
  const then = new Date(asOf);
  if (new Date(now).getTime() - then.getTime() < STALE_MS) return null;
  const h = then.getHours();
  const m = String(then.getMinutes()).padStart(2, "0");
  return `as of ${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "am" : "pm"}`;
}

/**
 * Whether a widget update should refetch. Android updates each placed widget
 * on its own timer, so four money widgets would fetch four times; one fetch
 * every 10 minutes serves them all.
 */
export function shouldRefetch(lastFetch: string | null, now: string): boolean {
  return lastFetch === null || new Date(now).getTime() - new Date(lastFetch).getTime() >= REFETCH_MS;
}
