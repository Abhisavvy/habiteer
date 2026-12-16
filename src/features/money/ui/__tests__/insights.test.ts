import { describe, expect, it } from "vitest";
import {
  bigPayments, classify, dailySpend, filterPayments, monthBounds, monthTotals, paceVsLastMonth, receivedByCategory, shiftMonth,
  topPayees, type InsightTxn,
} from "../insights";
import type { Category } from "../derived";

const cats: Category[] = [
  { id: "food", name: "Food", color: "#f00", kind: "expense" },
  { id: "rent", name: "Rent", color: "#0f0", kind: "fixed" },
  { id: "sip", name: "SIP", color: "#00f", kind: "saving" },
  { id: "card", name: "Card bill", color: "#000", kind: "transfer" },
  { id: "salary", name: "Salary", color: "#ff0", kind: "income" },
  { id: "interest", name: "Interest", color: "#0ff", kind: "income" },
];

let n = 0;
const t = (over: Partial<InsightTxn>): InsightTxn => ({
  id: `t${++n}`, direction: "debit", amountPaise: 10000, occurredOn: "2026-12-10", status: "inbox", categoryId: null,
  payeeRaw: "shop@ybl", payeeKey: "vpa:shop@ybl", matchKeys: ["vpa:shop@ybl"], instrument: "account", last4: "4321",
  channel: "upi", source: "email", ...over,
});

describe("monthBounds and shiftMonth", () => {
  it("gives the first and last day and the length", () => {
    expect(monthBounds("2026-12")).toEqual({ start: "2026-12-01", end: "2026-12-31", days: 31 });
    expect(monthBounds("2027-02")).toEqual({ start: "2027-02-01", end: "2027-02-28", days: 28 });
    expect(monthBounds("2028-02").days).toBe(29);
  });
  it("moves across years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
});

describe("classify — what a payment counts as", () => {
  it("counts unsorted debits and spending categories as spent, savings as saved", () => {
    expect(classify(t({}), cats)).toEqual({ spent: 10000, received: 0, saved: 0, unsorted: 10000 });
    expect(classify(t({ status: "confirmed", categoryId: "food" }), cats)).toMatchObject({ spent: 10000, unsorted: 0 });
    expect(classify(t({ status: "confirmed", categoryId: "sip" }), cats)).toMatchObject({ spent: 0, saved: 10000 });
  });
  it("leaves out transfers and payments marked not spending", () => {
    expect(classify(t({ status: "transfer" }), cats)).toEqual({ spent: 0, received: 0, saved: 0, unsorted: 0 });
    expect(classify(t({ status: "ignored" }), cats)).toEqual({ spent: 0, received: 0, saved: 0, unsorted: 0 });
  });
  it("nets a refund filed into a spending category, and counts other credits as received", () => {
    expect(classify(t({ direction: "credit", status: "confirmed", categoryId: "food" }), cats)).toMatchObject({ spent: -10000, received: 0 });
    expect(classify(t({ direction: "credit" }), cats)).toMatchObject({ spent: 0, received: 10000 });
  });
});

describe("monthTotals and paceVsLastMonth", () => {
  it("adds up a month", () => {
    const rows = [t({}), t({ status: "confirmed", categoryId: "rent", amountPaise: 500000 }), t({ direction: "credit", amountPaise: 2000 })];
    expect(monthTotals(rows, cats)).toEqual({ spent: 510000, received: 2000, saved: 0, unsorted: 10000, payments: 3 });
  });
  it("compares spending up to the same day of last month", () => {
    const now = [t({ occurredOn: "2026-12-03", amountPaise: 30000 }), t({ occurredOn: "2026-12-16", amountPaise: 30000 })];
    const prev = [t({ occurredOn: "2026-11-10", amountPaise: 50000 }), t({ occurredOn: "2026-11-20", amountPaise: 99900 })];
    expect(paceVsLastMonth(now, prev, cats, 16)).toEqual({ thisPaise: 60000, lastPaise: 50000, changePct: 20 });
  });
  it("uses the last day of a shorter month, and reports no change when last month had nothing", () => {
    const prev = [t({ occurredOn: "2027-02-28", amountPaise: 100 })];
    expect(paceVsLastMonth([t({ occurredOn: "2027-03-31", amountPaise: 100 })], prev, cats, 31).lastPaise).toBe(100);
    expect(paceVsLastMonth([t({})], [], cats, 16).changePct).toBeNull();
  });
});

describe("dailySpend", () => {
  it("gives one total per day of the month", () => {
    const days = dailySpend([t({ occurredOn: "2026-12-01" }), t({ occurredOn: "2026-12-01" }), t({ occurredOn: "2026-12-31", status: "transfer" })], "2026-12", cats);
    expect(days).toHaveLength(31);
    expect(days[0]).toBe(20000);
    expect(days[30]).toBe(0);
  });
});

describe("topPayees", () => {
  it("adds up spending per payee, joining every form of one payee", () => {
    const rows = [
      t({ payeeRaw: "pharma1@fbpe (SAMPLE PHARMA)", matchKeys: ["vpa:pharma1@fbpe", "mask:4:rma1@fbpe", "name:sample pharma"], amountPaise: 30000 }),
      t({ payeeRaw: "*****rma1@fbpe", matchKeys: ["mask:4:rma1@fbpe"], amountPaise: 20000 }),
      t({ payeeRaw: "big@ybl (BIG SHOP)", matchKeys: ["vpa:big@ybl", "name:big shop"], amountPaise: 45000 }),
      t({ payeeRaw: "x@ybl", matchKeys: ["vpa:x@ybl"], status: "transfer", amountPaise: 999999 }),
    ];
    expect(topPayees(rows, cats, 5)).toEqual([
      { name: "SAMPLE PHARMA", spentPaise: 50000, payments: 2, ids: [rows[0].id, rows[1].id] },
      { name: "BIG SHOP", spentPaise: 45000, payments: 1, ids: [rows[2].id] },
    ]);
  });
});

describe("bigPayments", () => {
  it("lists spending at or over the threshold, biggest first", () => {
    const rows = [t({ amountPaise: 250000 }), t({ amountPaise: 199900 }), t({ amountPaise: 900000, status: "transfer" }), t({ amountPaise: 300000 })];
    expect(bigPayments(rows, cats, 200000).map((r) => r.amountPaise)).toEqual([300000, 250000]);
  });
});

describe("filterPayments", () => {
  const rows = [
    t({ payeeRaw: "big@ybl (BIG SHOP)", occurredOn: "2026-12-02" }),
    t({ payeeRaw: "*****rma1@fbpe", instrument: "card", last4: "8765", occurredOn: "2026-12-05", status: "confirmed", categoryId: "food" }),
    t({ payeeRaw: "Cash at the market", source: "manual", instrument: "cash", note: "vegetables", occurredOn: "2026-12-05" }),
  ];
  it("searches payee and note, case-insensitively", () => {
    expect(filterPayments(rows, { query: "big" }).map((r) => r.id)).toEqual([rows[0].id]);
    expect(filterPayments(rows, { query: "VEG" }).map((r) => r.id)).toEqual([rows[2].id]);
  });
  it("filters by day, category (or unsorted), instrument and source, newest first", () => {
    expect(filterPayments(rows, { day: "2026-12-05" }).map((r) => r.id)).toEqual([rows[1].id, rows[2].id]);
    expect(filterPayments(rows, { categoryId: "food" })).toHaveLength(1);
    expect(filterPayments(rows, { categoryId: "unsorted" })).toHaveLength(2);
    expect(filterPayments(rows, { instrument: "card" })).toHaveLength(1);
    expect(filterPayments(rows, { source: "manual" })).toHaveLength(1);
    expect(filterPayments(rows, {}).map((r) => r.occurredOn)).toEqual(["2026-12-05", "2026-12-05", "2026-12-02"]);
  });
});

describe("income", () => {
  it("counts a credit filed into income as received, never as spending", () => {
    expect(classify(t({ direction: "credit", status: "confirmed", categoryId: "salary" }), cats)).toEqual({
      spent: 0, received: 10000, saved: 0, unsorted: 0,
    });
  });

  it("lists money in by source: income categories, then other credits, then unsorted; refunds apart", () => {
    const rows = [
      t({ direction: "credit", status: "confirmed", categoryId: "salary", amountPaise: 5000000 }),
      t({ direction: "credit", status: "confirmed", categoryId: "salary", amountPaise: 1000000 }),
      t({ direction: "credit", status: "confirmed", categoryId: "interest", amountPaise: 30000 }),
      t({ direction: "credit", status: "confirmed", categoryId: "food", amountPaise: 20000 }), // a refund
      t({ direction: "credit", status: "confirmed", categoryId: "sip", amountPaise: 40000 }), // money back from savings
      t({ direction: "credit", status: "inbox", amountPaise: 70000 }),
      t({ direction: "credit", status: "transfer", amountPaise: 999999 }),
      t({ direction: "debit", status: "confirmed", categoryId: "food", amountPaise: 50000 }),
    ];
    expect(receivedByCategory(rows, cats)).toEqual([
      { key: "salary", name: "Salary", kind: "income", paise: 6000000, payments: 2 },
      { key: "interest", name: "Interest", kind: "income", paise: 30000, payments: 1 },
      { key: "sip", name: "SIP", kind: "other", paise: 40000, payments: 1 },
      { key: "unsorted", name: "Not sorted yet", kind: "unsorted", paise: 70000, payments: 1 },
      { key: "refunds", name: "Refunds", kind: "refund", paise: 20000, payments: 1 },
    ]);
  });

  it("adds up to the month's received total, refunds aside", () => {
    const rows = [
      t({ direction: "credit", status: "confirmed", categoryId: "salary", amountPaise: 5000000 }),
      t({ direction: "credit", status: "inbox", amountPaise: 70000 }),
      t({ direction: "credit", status: "confirmed", categoryId: "food", amountPaise: 20000 }),
    ];
    const sum = receivedByCategory(rows, cats).filter((r) => r.kind !== "refund").reduce((a, r) => a + r.paise, 0);
    expect(sum).toBe(monthTotals(rows, cats).received);
  });

  it("is empty when no money came in", () => {
    expect(receivedByCategory([t({})], cats)).toEqual([]);
  });
});
