import { describe, expect, it } from "vitest";
import {
  buildMoneySnapshot, buildPantrySnapshot, pantryRowsForHeight, ranOutLocally, shouldRefetch, staleLabel, type MoneyInput,
} from "../lifeSnapshot";
import type { InsightTxn } from "@/features/money/ui/insights";
import type { Category } from "@/features/money/ui/derived";
import type { Grocery } from "@/features/recipes/groceries";

const cats: Category[] = [
  { id: "food", name: "Food", color: "#f00", kind: "expense" },
  { id: "rent", name: "Rent", color: "#0f0", kind: "fixed" },
];

let n = 0;
const t = (over: Partial<InsightTxn>): InsightTxn => ({
  id: `t${++n}`, direction: "debit", amountPaise: 10000, occurredOn: "2026-12-10", status: "confirmed", categoryId: "food",
  payeeRaw: "shop@ybl", payeeKey: "vpa:shop@ybl", matchKeys: ["vpa:shop@ybl"], instrument: "account", last4: "4321",
  channel: "upi", source: "email", ...over,
});

const base: MoneyInput = {
  today: "2026-12-16",
  now: "2026-12-16T10:00:00.000Z",
  rows: [],
  prevRows: [],
  categories: cats,
  budgets: [],
  toSort: 0,
  inboxClearDays: [],
  questClaims: [],
};

describe("buildMoneySnapshot — what the money widgets show", () => {
  it("adds up this month's spending and the card part of it, in whole paise", () => {
    const s = buildMoneySnapshot({
      ...base,
      rows: [t({ amountPaise: 784_2069 }), t({ amountPaise: 2_366_269, instrument: "card", last4: "1111" })],
    });
    expect(s.month).toBe("2026-12");
    expect(s.spentPaise).toBe(10_208_338);
    expect(s.cardPaise).toBe(2_366_269);
  });

  it("compares with last month by the same day", () => {
    const s = buildMoneySnapshot({
      ...base,
      rows: [t({ amountPaise: 59_000 })],
      prevRows: [t({ occurredOn: "2026-11-10", amountPaise: 100_000 }), t({ occurredOn: "2026-11-20", amountPaise: 900_000 })],
    });
    expect(s.paceLine).toBe("41% less than by 16 Nov");
    expect(s.paceDown).toBe(true);
  });

  it("has no pace line when last month had no spending by then", () => {
    expect(buildMoneySnapshot({ ...base, rows: [t({})] }).paceLine).toBeNull();
  });

  it("shows the overall budget as a bar", () => {
    const s = buildMoneySnapshot({
      ...base,
      budgets: [{ name: "Month", categoryId: null, amountPaise: 1_000_000, spentPaise: 600_000 }],
    });
    expect(s.cap).toEqual({ spentPaise: 600_000, amountPaise: 1_000_000, usedPct: 60, pacePct: 52, state: "ok" });
  });

  it("watches the budget most at risk: over beats ahead of pace beats on track", () => {
    const s = buildMoneySnapshot({
      ...base,
      budgets: [
        { name: "Groceries", categoryId: "g", amountPaise: 1_500_000, spentPaise: 300_000 },
        { name: "Zomato", categoryId: "z", amountPaise: 600_000, spentPaise: 540_000 },
        { name: "Electricity", categoryId: "e", amountPaise: 12_000, spentPaise: 57_300 },
        { name: "Month", categoryId: null, amountPaise: 9_000_000, spentPaise: 9_500_000 },
      ],
    });
    expect(s.watch).toMatchObject({ name: "Electricity", state: "over", usedPct: 478 });
    const noOver = buildMoneySnapshot({
      ...base,
      budgets: [
        { name: "Groceries", categoryId: "g", amountPaise: 1_500_000, spentPaise: 300_000 },
        { name: "Zomato", categoryId: "z", amountPaise: 600_000, spentPaise: 540_000 },
      ],
    });
    expect(noOver.watch).toMatchObject({ name: "Zomato", state: "warn" });
  });

  it("watches nothing without category budgets", () => {
    expect(buildMoneySnapshot({ ...base, budgets: [{ name: "Month", categoryId: null, amountPaise: 100, spentPaise: 0 }] }).watch).toBeNull();
  });

  it("carries the payments to sort and the Sort the Loot quest", () => {
    const s = buildMoneySnapshot({ ...base, toSort: 217, inboxClearDays: ["2026-12-14", "2026-12-15", "2026-12-09"] });
    expect(s.toSort).toBe(217);
    expect(s.sortQuest).toEqual({ progress: 2, goal: 4, reward: 20, claimed: false });
    const claimed = buildMoneySnapshot({ ...base, questClaims: [{ questId: "sort_the_loot", week: "2026-12-14" }] });
    expect(claimed.sortQuest?.claimed).toBe(true);
  });
});

describe("staleLabel and shouldRefetch", () => {
  const at = (h: number, m: number) => new Date(2026, 11, 16, h, m).toISOString();

  it("says nothing while the data is under 45 minutes old", () => {
    expect(staleLabel(at(16, 0), at(16, 44))).toBeNull();
  });

  it("names the time once the data is older", () => {
    expect(staleLabel(at(16, 30), at(17, 30))).toBe("as of 4:30 pm");
    expect(staleLabel(at(9, 5), at(11, 0))).toBe("as of 9:05 am");
    expect(staleLabel(at(0, 15), at(2, 0))).toBe("as of 12:15 am");
  });

  it("refetches only when the last fetch is 10 minutes old, so four widgets don't fetch four times", () => {
    expect(shouldRefetch(at(16, 0), at(16, 9))).toBe(false);
    expect(shouldRefetch(at(16, 0), at(16, 10))).toBe(true);
    expect(shouldRefetch(null, at(16, 0))).toBe(true);
  });
});

describe("buildPantrySnapshot — the Pantry widget", () => {
  const g = (name: string, over: Partial<Grocery> = {}): Grocery => ({
    id: name, name, key: name.toLowerCase(), quantity: null, unit: null, inStock: true, lastSeenAt: "2026-12-10T10:00:00Z", ...over,
  });

  it("lists in-stock items by name, capitalised, with amounts", () => {
    const s = buildPantrySnapshot(
      [g("paneer", { quantity: 200, unit: "g" }), g("Milk", { quantity: 450, unit: "ml" }), g("Onion", { inStock: false }), g("bread")],
      "2026-12-16T10:00:00.000Z",
    );
    expect(s.items).toEqual([
      { id: "bread", name: "Bread", amount: "" },
      { id: "Milk", name: "Milk", amount: "450 ml" },
      { id: "paneer", name: "Paneer", amount: "200 g" },
    ]);
    expect(s.total).toBe(3);
  });

  it("drops an item at once when it's marked ran out from the widget", () => {
    const s = buildPantrySnapshot([g("Milk"), g("Bread")], "2026-12-16T10:00:00.000Z");
    const after = ranOutLocally(s, "Milk");
    expect(after.items.map((i) => i.id)).toEqual(["Bread"]);
    expect(after.total).toBe(1);
  });

  it("fits rows to the widget's height, between 1 and 8", () => {
    expect(pantryRowsForHeight(110)).toBe(1);
    expect(pantryRowsForHeight(250)).toBe(5);
    expect(pantryRowsForHeight(1000)).toBe(8);
  });
});

describe("card budgets in the money widgets", () => {
  it("never takes a card budget for the overall budget, and can watch it", () => {
    const s = buildMoneySnapshot({
      ...base,
      budgets: [
        { name: "Credit Card Expenses", categoryId: null, instrument: "card", amountPaise: 6_500_000, spentPaise: 7_000_000 },
        { name: "Groceries", categoryId: "g", amountPaise: 1_500_000, spentPaise: 300_000 },
      ],
    });
    expect(s.cap).toBeNull();
    expect(s.watch).toMatchObject({ name: "Credit Card Expenses", state: "over" });
  });
});
