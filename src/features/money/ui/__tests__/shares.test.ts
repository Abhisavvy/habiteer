import { describe, expect, it } from "vitest";
import { distinctColors, earnParts, shares, spendCounts, spendParts } from "../shares";
import type { Category } from "../derived";
import type { InsightTxn, MoneyInRow } from "../insights";

const pcts = (paise: number[]) => shares(paise.map((p, i) => ({ key: `k${i}`, paise: p }))).map((s) => s.pct);
const labels = (paise: number[]) => shares(paise.map((p, i) => ({ key: `k${i}`, paise: p }))).map((s) => s.label);

describe("shares — each part's whole-number share, adding up to 100", () => {
  it("gives exact shares as they are", () => {
    expect(pcts([500_000, 300_000, 200_000])).toEqual([50, 30, 20]);
  });
  it("hands the leftover points to the largest remainders, so the total is 100", () => {
    expect(pcts([100, 100, 100])).toEqual([34, 33, 33]);
    expect(pcts([1_000, 2_000, 3_000, 4_000, 5_000, 6_000, 7_000])).toEqual([4, 7, 11, 14, 18, 21, 25]);
    expect(pcts([1_000, 2_000, 3_000, 4_000, 5_000, 6_000, 7_000]).reduce((a, b) => a + b)).toBe(100);
  });
  it("labels a share under 1% that isn't zero as <1%", () => {
    expect(labels([99_950, 50])).toEqual(["100%", "<1%"]);
  });
  it("counts a negative part (refunds over spending) as nothing", () => {
    expect(pcts([-500, 1_000])).toEqual([0, 100]);
    expect(labels([-500, 1_000])).toEqual(["0%", "100%"]);
  });
  it("is all zero for an empty month, in the same order", () => {
    expect(shares([{ key: "a", paise: 0 }, { key: "b", paise: 0 }])).toEqual([
      { key: "a", paise: 0, pct: 0, label: "0%" },
      { key: "b", paise: 0, pct: 0, label: "0%" },
    ]);
    expect(shares([])).toEqual([]);
  });
});

describe("spendParts and earnParts — what the shares are of", () => {
  it("is every spending category plus what's unsorted", () => {
    const summary = {
      rows: [{ categoryId: "food", name: "Food", spentPaise: 600_000, budgetPaise: 0 }, { categoryId: "rent", name: "Rent", spentPaise: 300_000, budgetPaise: 0 }],
      totalPaise: 1_000_000,
      unsortedPaise: 100_000,
    };
    expect(spendParts(summary)).toEqual([
      { key: "food", paise: 600_000 },
      { key: "rent", paise: 300_000 },
      { key: "unsorted", paise: 100_000 },
    ]);
    expect(spendParts({ ...summary, unsortedPaise: 0 }).map((p) => p.key)).toEqual(["food", "rent"]);
  });
  it("keeps refunds out of money in and hands them back apart", () => {
    const rows: MoneyInRow[] = [
      { key: "salary", name: "Salary", kind: "income", paise: 9_000_000, payments: 1 },
      { key: "other", name: "Other money in", kind: "other", paise: 100_000, payments: 2 },
      { key: "refunds", name: "Refunds", kind: "refund", paise: 50_000, payments: 1 },
    ];
    const e = earnParts(rows);
    expect(e.rows.map((r) => r.key)).toEqual(["salary", "other"]);
    expect(e.refunds?.paise).toBe(50_000);
    expect(earnParts(rows.slice(0, 2)).refunds).toBeNull();
  });
});

describe("spendCounts — how many payments make up each category's spending", () => {
  it("counts filed spending only, not transfers, money in or other kinds", () => {
    const cats: Category[] = [
      { id: "food", name: "Food", color: "#f00", kind: "expense" },
      { id: "sip", name: "SIP", color: "#00f", kind: "saving" },
    ];
    let n = 0;
    const t = (over: Partial<InsightTxn>): InsightTxn => ({
      id: `t${++n}`, direction: "debit", amountPaise: 10_000, occurredOn: "2026-12-10", status: "confirmed", categoryId: "food",
      payeeRaw: "shop", payeeKey: "shop", matchKeys: [], instrument: "account", last4: null, channel: "upi", source: "email", ...over,
    });
    const counts = spendCounts([t({}), t({}), t({ status: "transfer" }), t({ categoryId: "sip" }), t({ direction: "credit" })], cats);
    expect(counts.get("food")).toBe(2);
    expect(counts.has("sip")).toBe(false);
  });
});

describe("distinctColors — every row of a share view gets a colour you can see and tell apart", () => {
  const palette = ["#111111", "#222222", "#333333"];
  it("keeps a category's own colour when it is visible and not taken", () => {
    expect(distinctColors(["#6B3EF0", "#16B98A"], palette)).toEqual(["#6B3EF0", "#16B98A"]);
  });
  it("swaps a repeated colour for the next unused palette colour", () => {
    expect(distinctColors(["#888888", "#888888", "#888888"], palette)).toEqual(["#888888", "#111111", "#222222"]);
  });
  it("swaps a white or near-white colour, which vanishes on the card", () => {
    expect(distinctColors(["#FFFFFF", "#fdfdfd", "#6B3EF0"], palette)).toEqual(["#111111", "#222222", "#6B3EF0"]);
  });
  it("skips palette colours a category already uses", () => {
    expect(distinctColors(["#ffffff", "#111111"], palette)).toEqual(["#222222", "#111111"]);
  });
});
