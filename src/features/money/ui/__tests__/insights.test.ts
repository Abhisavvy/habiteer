import { describe, expect, it } from "vitest";
import {
  bigPayments, cardSpend, categoryChips, classify, dailySpend, filterPayments, latestFirst, monthBounds, monthTotals, paceVsLastMonth, receivedByCategory,
  shiftMonth, topPayees, type InsightTxn,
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
  it("lists spending at or over the threshold, latest first", () => {
    const rows = [
      t({ amountPaise: 300000, occurredOn: "2026-12-03" }),
      t({ amountPaise: 199900, occurredOn: "2026-12-12" }),
      t({ amountPaise: 900000, status: "transfer", occurredOn: "2026-12-14" }),
      t({ amountPaise: 250000, occurredOn: "2026-12-11" }),
    ];
    expect(bigPayments(rows, cats, 200000).map((r) => r.amountPaise)).toEqual([250000, 300000]);
  });
});

describe("latestFirst — every payment list reads latest first", () => {
  it("orders by day, then by the payment's time within the day", () => {
    const rows = [
      t({ id: "a", occurredOn: "2026-12-15", receivedAt: "2026-12-15T09:00:00Z" }),
      t({ id: "b", occurredOn: "2026-12-16", receivedAt: "2026-12-16T05:00:00Z" }),
      t({ id: "c", occurredOn: "2026-12-16", source: "sms", receivedAt: "2026-12-16T12:00:00Z" }),
      t({ id: "d", occurredOn: "2026-12-16", source: "manual", receivedAt: null, createdAt: "2026-12-16T08:00:00Z" }),
    ];
    expect(latestFirst(rows).map((r) => r.id)).toEqual(["c", "d", "b", "a"]);
  });
  it("puts a statement row last in its day, since its import time isn't when it was paid", () => {
    const rows = [
      t({ id: "stmt", occurredOn: "2026-12-15", source: "statement", receivedAt: "2026-12-16T13:00:00Z", createdAt: "2026-12-16T13:00:00Z" }),
      t({ id: "alert", occurredOn: "2026-12-15", receivedAt: "2026-12-15T06:00:00Z" }),
      t({ id: "today", occurredOn: "2026-12-16", receivedAt: "2026-12-16T04:00:00Z" }),
    ];
    expect(latestFirst(rows).map((r) => r.id)).toEqual(["today", "alert", "stmt"]);
  });
  it("leaves the rows it was given in their order", () => {
    const rows = [t({ id: "x", occurredOn: "2026-12-01" }), t({ id: "y", occurredOn: "2026-12-02" })];
    latestFirst(rows);
    expect(rows.map((r) => r.id)).toEqual(["x", "y"]);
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
  it("puts the latest payment of a day first, by the alert's time or else when it arrived", () => {
    const day = [
      t({ payeeRaw: "Sample Shop", occurredOn: "2026-12-16", receivedAt: "2026-12-16T11:25:00Z" }),
      t({ payeeRaw: "Zomato", occurredOn: "2026-12-16", receivedAt: "2026-12-16T05:20:00Z" }),
      t({ payeeRaw: "account *1111", occurredOn: "2026-12-16", receivedAt: null, createdAt: "2026-12-16T13:22:37Z" }),
      t({ payeeRaw: "CRED Club", occurredOn: "2026-12-16", receivedAt: "2026-12-16T13:14:48Z" }),
      t({ payeeRaw: "Yesterday", occurredOn: "2026-12-15", receivedAt: "2026-12-15T23:00:00Z" }),
    ];
    expect(filterPayments(day, {}).map((r) => r.payeeRaw)).toEqual(["account *1111", "CRED Club", "Sample Shop", "Zomato", "Yesterday"]);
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

describe("cardSpend — the On your card box", () => {
  const card = (over: Partial<InsightTxn>) => t({ instrument: "card", last4: "1111", channel: "card_upi", ...over });

  it("adds up card spending only, by category, biggest first", () => {
    const rows = [
      card({ status: "confirmed", categoryId: "food", amountPaise: 30000 }),
      card({ status: "confirmed", categoryId: "rent", amountPaise: 50000 }),
      card({ status: "confirmed", categoryId: "food", amountPaise: 25000 }),
      t({ status: "confirmed", categoryId: "food", amountPaise: 99900 }),
    ];
    const c = cardSpend(rows, cats);
    expect(c.spentPaise).toBe(105000);
    expect(c.payments).toBe(3);
    expect(c.byCategory).toEqual([
      { categoryId: "food", name: "Food", paise: 55000 },
      { categoryId: "rent", name: "Rent", paise: 50000 },
    ]);
  });

  it("counts unsorted card payments in the total and as unsorted, not under a category", () => {
    const c = cardSpend([card({ amountPaise: 12000 }), card({ status: "confirmed", categoryId: "food" })], cats);
    expect(c.spentPaise).toBe(22000);
    expect(c.unsortedPaise).toBe(12000);
    expect(c.byCategory).toEqual([{ categoryId: "food", name: "Food", paise: 10000 }]);
  });

  it("takes card refunds off their category and the total", () => {
    const c = cardSpend(
      [card({ status: "confirmed", categoryId: "food", amountPaise: 30000 }), card({ direction: "credit", status: "confirmed", categoryId: "food", amountPaise: 5000 })],
      cats,
    );
    expect(c.spentPaise).toBe(25000);
    expect(c.byCategory).toEqual([{ categoryId: "food", name: "Food", paise: 25000 }]);
  });

  it("leaves out transfers, payments marked not spending, savings and money received", () => {
    const c = cardSpend(
      [
        card({ status: "transfer" }),
        card({ status: "ignored" }),
        card({ status: "confirmed", categoryId: "sip" }),
        card({ direction: "credit", status: "confirmed", categoryId: "salary" }),
      ],
      cats,
    );
    expect(c).toMatchObject({ spentPaise: 0, unsortedPaise: 0, payments: 0, byCategory: [] });
  });

  it("names the cards used, once each", () => {
    const c = cardSpend([card({ last4: "2222" }), card({}), card({}), card({ last4: null })], cats);
    expect(c.cards).toEqual(["1111", "2222"]);
  });
});

describe("categoryChips — the collapsible category filter on the payments list", () => {
  // Payment counts this month: rent 4, sip 3, food 2, salary 2, interest 1, card 0.
  const filed = (categoryId: string, k: number) => Array.from({ length: k }, () => t({ status: "confirmed", categoryId }));
  const rows = [...filed("rent", 4), ...filed("sip", 3), ...filed("food", 2), ...filed("salary", 2), ...filed("interest", 1), t({})];
  const ids = (c: { shown: { id: string }[] }) => c.shown.map((x) => x.id);

  it("orders used categories by payment count, ties in the categories' own order, and skips unused ones", () => {
    const c = categoryChips(rows, cats, { expanded: true });
    expect(ids(c)).toEqual(["rent", "sip", "food", "salary", "interest"]);
    expect(c.hidden).toBe(0);
    expect(c.collapsible).toBe(false);
  });

  it("shows the top few when collapsed and counts the rest", () => {
    const c = categoryChips(rows, cats, { expanded: false, limit: 2 });
    expect(ids(c)).toEqual(["rent", "sip"]);
    expect(c.hidden).toBe(3);
    expect(c.collapsible).toBe(true);
  });

  it("keeps the same order when expanded, so the top chips don't move", () => {
    const c = categoryChips(rows, cats, { expanded: true, limit: 2 });
    expect(ids(c)).toEqual(["rent", "sip", "food", "salary", "interest"]);
    expect(c.hidden).toBe(0);
    expect(c.collapsible).toBe(true);
  });

  it("never hides the selected category", () => {
    const c = categoryChips(rows, cats, { expanded: false, limit: 2, selectedId: "interest" });
    expect(ids(c)).toEqual(["rent", "sip", "interest"]);
    expect(c.hidden).toBe(2);
  });

  it("never hides a single chip behind a '+1 more' chip", () => {
    const c = categoryChips(rows, cats, { expanded: false, limit: 4 });
    expect(ids(c)).toHaveLength(5);
    expect(c.hidden).toBe(0);
    expect(c.collapsible).toBe(false);
  });
});
