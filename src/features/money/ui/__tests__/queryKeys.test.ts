import { describe, expect, it } from "vitest";
import { isPaymentQuery } from "../queryKeys";

describe("isPaymentQuery — what a payment change must refresh", () => {
  it("covers every payment list", () => {
    for (const k of ["moneyInbox", "moneyInboxCount", "moneySince", "moneyRange", "moneyTxn", "moneyHistory"]) {
      expect(isPaymentQuery([k, "x"])).toBe(true);
    }
  });

  it("covers the server's budget, pledge and savings figures, which sum sorted payments", () => {
    for (const k of ["moneyGoalBudgets", "moneyGoalPledges", "moneyGoalPledgeCheck", "moneyGoalSavings", "moneyGoalSavingsCheck"]) {
      expect(isPaymentQuery([k])).toBe(true);
    }
  });

  it("leaves categories, budget definitions and known balances alone", () => {
    for (const k of ["moneyCategories", "moneyBudgets", "moneyBalances", "trackables", "coinBalance"]) {
      expect(isPaymentQuery([k])).toBe(false);
    }
  });
});
