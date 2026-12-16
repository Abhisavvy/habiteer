import { describe, expect, it } from "vitest";
import { BUDGET_CHECKPOINT_DAYS, GOAL_CHECKPOINT_COUNT } from "@/features/gamification/constants";
import { budgetLabel, budgetPace, budgetTotals, isCapBudget, milestonesReached, pledgeMonths, pledgePreview, savingsPlan } from "../derived";

describe("budgetPace — how a budget is doing this month", () => {
  it("is on track when spending trails the month", () => {
    expect(budgetPace({ spentPaise: 30000, amountPaise: 100000, day: 15, daysInMonth: 30 }))
      .toEqual({ usedPct: 30, pacePct: 50, state: "ok" });
  });
  it("is at risk from 80% used, or when running ahead of the pace by more than 10% of the budget", () => {
    expect(budgetPace({ spentPaise: 80000, amountPaise: 100000, day: 29, daysInMonth: 30 }).state).toBe("warn");
    expect(budgetPace({ spentPaise: 61000, amountPaise: 100000, day: 15, daysInMonth: 30 }).state).toBe("warn");
    expect(budgetPace({ spentPaise: 59000, amountPaise: 100000, day: 15, daysInMonth: 30 }).state).toBe("ok");
  });
  it("is over past the amount, and treats a past month as fully elapsed", () => {
    expect(budgetPace({ spentPaise: 100001, amountPaise: 100000, day: 30, daysInMonth: 30 }).state).toBe("over");
    expect(budgetPace({ spentPaise: 100000, amountPaise: 100000, day: 30, daysInMonth: 30 })).toEqual({ usedPct: 100, pacePct: 100, state: "warn" });
  });
  it("never goes negative after refunds", () => {
    expect(budgetPace({ spentPaise: -5000, amountPaise: 100000, day: 3, daysInMonth: 31 }).usedPct).toBe(0);
  });
});

describe("savingsPlan — where a savings goal stands", () => {
  it("says what is left, per month, and whether it is behind the straight line", () => {
    expect(savingsPlan({ savedPaise: 2000000, targetPaise: 10000000, startsOn: "2026-12-01", targetOn: "2027-05-31", today: "2026-12-16" }))
      .toEqual({ pct: 20, remainingPaise: 8000000, monthsLeft: 6, perMonthPaise: 1333334, expectedPct: 8, state: "on_track" });
    expect(savingsPlan({ savedPaise: 0, targetPaise: 10000000, startsOn: "2026-06-01", targetOn: "2027-05-31", today: "2026-12-16" }).state).toBe("behind");
  });
  it("is done at the target, and past the date counts the last month as one", () => {
    expect(savingsPlan({ savedPaise: 10000000, targetPaise: 10000000, startsOn: "2026-12-01", targetOn: "2027-05-31", today: "2026-12-16" }))
      .toMatchObject({ pct: 100, remainingPaise: 0, perMonthPaise: 0, state: "done" });
    expect(savingsPlan({ savedPaise: 0, targetPaise: 100, startsOn: "2026-01-01", targetOn: "2026-06-30", today: "2026-12-16" }))
      .toMatchObject({ monthsLeft: 1, perMonthPaise: 100, state: "behind" });
  });
});

describe("milestonesReached", () => {
  it("counts 25, 50, 75 and 100%", () => {
    expect([0, 24.9, 25, 74, 99.9, 100, 140].map(milestonesReached)).toEqual([0, 0, 1, 2, 3, 4, 4]);
  });
});

describe("pledgeMonths — which months a budget pledge can cover", () => {
  it("offers this month until the 7th, and next month always", () => {
    expect(pledgeMonths("2026-12-07")).toEqual(["2026-12", "2027-01"]);
    expect(pledgeMonths("2026-12-08")).toEqual(["2027-01"]);
  });
});

describe("pledgePreview — what a stake pays back", () => {
  it("returns a quarter per week on pace, the rest at month end, plus a 50% bonus", () => {
    expect(pledgePreview(50)).toEqual({ perWeek: 12, atMonthEnd: 14, bonus: 25, best: 75 });
  });
});


describe("budget pledge constants", () => {
  it("has one weekly checkpoint fewer than a habit pledge, because month end is the last one", () => {
    expect(BUDGET_CHECKPOINT_DAYS.length + 1).toBe(GOAL_CHECKPOINT_COUNT);
    expect(Math.max(...BUDGET_CHECKPOINT_DAYS)).toBeLessThan(28);
  });
});

describe("budgetTotals — the Money tab's Total budget card", () => {
  const b = (categoryId: string | null, amountPaise: number, spentPaise: number) => ({ categoryId, amountPaise, spentPaise });

  it("adds up the category budgets and what was spent in them, with the month's pace", () => {
    const t = budgetTotals([b("rent", 3_600_000, 3_450_000), b("groc", 1_500_000, 442_000)], 7_962_100, 16, 31);
    expect(t).toMatchObject({ budgetedPaise: 5_100_000, spentInPaise: 3_892_000, outsidePaise: 4_070_100, budgets: 2 });
    expect(t?.usedPct).toBe(76);
    expect(t?.pacePct).toBe(52);
    expect(t?.state).toBe("warn");
  });

  it("leaves out the overall budget, which the Spent card already shows", () => {
    const t = budgetTotals([b(null, 9_000_000, 7_962_100), b("groc", 1_500_000, 442_000)], 7_962_100, 16, 31);
    expect(t).toMatchObject({ budgetedPaise: 1_500_000, spentInPaise: 442_000, budgets: 1 });
  });

  it("counts a category's spending once when two budgets share it", () => {
    const t = budgetTotals([b("groc", 1_000_000, 442_000), b("groc", 500_000, 442_000)], 442_000, 16, 31);
    expect(t).toMatchObject({ budgetedPaise: 1_500_000, spentInPaise: 442_000, outsidePaise: 0 });
  });

  it("never reports negative spending outside budgets", () => {
    expect(budgetTotals([b("groc", 1_000_000, 500_000)], 400_000, 16, 31)?.outsidePaise).toBe(0);
  });

  it("is null with no category budgets", () => {
    expect(budgetTotals([b(null, 9_000_000, 0)], 0, 16, 31)).toBeNull();
    expect(budgetTotals([], 0, 16, 31)).toBeNull();
  });
});

describe("card budgets (PLAN-card-budget.md)", () => {
  const cats = (id: string | null) => (id === "food" ? "Food" : "Budget");

  it("labels a budget by what it covers", () => {
    expect(budgetLabel({ categoryId: null, instrument: null }, cats)).toBe("All spending");
    expect(budgetLabel({ categoryId: null, instrument: "card" }, cats)).toBe("On the card");
    expect(budgetLabel({ categoryId: "food", instrument: null }, cats)).toBe("Food");
  });

  it("knows the overall cap from a card budget, though neither has a category", () => {
    expect(isCapBudget({ categoryId: null, instrument: null })).toBe(true);
    expect(isCapBudget({ categoryId: null, instrument: "card" })).toBe(false);
    expect(isCapBudget({ categoryId: "food", instrument: null })).toBe(false);
  });

  it("leaves a card budget out of the Total budget, since its purchases already count in their categories", () => {
    const t = budgetTotals(
      [
        { categoryId: "food", instrument: null, amountPaise: 1_000_000, spentPaise: 400_000 },
        { categoryId: null, instrument: "card", amountPaise: 6_500_000, spentPaise: 2_366_300 },
      ],
      5_000_000, 16, 31,
    );
    expect(t).toMatchObject({ budgetedPaise: 1_000_000, spentInPaise: 400_000, budgets: 1 });
  });
});
