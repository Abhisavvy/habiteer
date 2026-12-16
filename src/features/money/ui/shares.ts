import type { Category, MonthRow } from "./derived";
import { classify, type InsightTxn, type MoneyInRow } from "./insights";

/**
 * Shares of a month's money (PLAN-category-share.md): each part's whole-number
 * percentage, from the same totals the ₹ view shows, so the two views agree.
 */

export type SharePart = { key: string; paise: number };
export type Share = { key: string; paise: number; pct: number; label: string };

/**
 * Each part's share as a whole percentage, in the order given. Rounded by
 * largest remainder, so the shares add up to exactly 100 (ties go to the
 * earlier part). A negative part (refunds over spending) counts as nothing. A
 * share under 1% that isn't zero is labelled "<1%".
 */
export function shares(parts: SharePart[]): Share[] {
  const sizes = parts.map((p) => Math.max(0, p.paise));
  const total = sizes.reduce((a, b) => a + b, 0);
  if (total === 0) return parts.map((p) => ({ key: p.key, paise: p.paise, pct: 0, label: "0%" }));
  const exact = sizes.map((s) => (s * 100) / total);
  const pct = exact.map(Math.floor);
  let left = 100 - pct.reduce((a, b) => a + b, 0);
  // Hand the leftover points to the biggest fractional parts, earliest first on a tie.
  const order = exact.map((e, i) => ({ i, rem: e - Math.floor(e) })).sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    pct[i]++;
    left--;
  }
  return parts.map((p, i) => ({
    key: p.key,
    paise: p.paise,
    pct: pct[i],
    label: pct[i] === 0 && sizes[i] > 0 ? "<1%" : `${pct[i]}%`,
  }));
}

/** The month's spending parts: every spending category, then what's still unsorted. */
export function spendParts(summary: { rows: MonthRow[]; unsortedPaise: number }): SharePart[] {
  const parts = summary.rows.map((r) => ({ key: r.categoryId, paise: r.spentPaise }));
  return summary.unsortedPaise > 0 ? [...parts, { key: "unsorted", paise: summary.unsortedPaise }] : parts;
}

/** Money in for the share view: refunds come off spending, so they stand apart. */
export function earnParts(rows: MoneyInRow[]): { rows: MoneyInRow[]; refunds: MoneyInRow | null } {
  return { rows: rows.filter((r) => r.kind !== "refund"), refunds: rows.find((r) => r.kind === "refund") ?? null };
}

/** How many payments make up each category's spending (filed spending only). */
export function spendCounts(rows: InsightTxn[], categories: Category[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const t of rows) {
    if (t.categoryId && classify(t, categories).spent > 0) counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1);
  }
  return counts;
}

/** Colours that read on the cream card and apart from each other. */
export const SHARE_PALETTE = [
  "#6B3EF0", "#16B98A", "#FF6A3D", "#FFC23C", "#2F80ED", "#E84393", "#00A8A8", "#8E5B3A", "#9B59B6", "#B03A2E", "#5D6D7E", "#7A7A00",
];

/** Relative luminance of a #rgb or #rrggbb colour (0 black … 1 white); null if not hex. */
function luminance(color: string): number | null {
  const h = color.trim().replace(/^#/, "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * One colour per row of a share view, in order. A category keeps its own
 * colour if it shows on the card and no earlier row has it; otherwise it takes
 * the next palette colour nobody uses. Out of palette colours, it keeps its own.
 */
export function distinctColors(colors: string[], palette: string[] = SHARE_PALETTE): string[] {
  const norm = (c: string) => c.trim().toLowerCase();
  const seen = new Set<string>();
  const keep = colors.map((c) => {
    const visible = (luminance(c) ?? 0) <= 0.85;
    const fresh = !seen.has(norm(c));
    if (visible && fresh) seen.add(norm(c));
    return visible && fresh;
  });
  const free = palette.filter((p) => !seen.has(norm(p)));
  return colors.map((c, i) => (keep[i] ? c : free.shift() ?? c));
}
