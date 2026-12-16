import { describe, expect, it } from "vitest";
import { reconcile, type StoredTxn } from "../reconcile";
import type { StatementLine } from "../hdfcStatement";

const line = (over: Partial<StatementLine>): StatementLine => ({
  date: "2026-09-16", narration: "UPI-X-X@YBL-YESB0000001-600000000001-UPI", ref: "0000600000000001",
  direction: "debit", amountPaise: 10000, balancePaise: null, ...over,
});
const txn = (over: Partial<StoredTxn>): StoredTxn => ({
  id: "t1", ref: "600000000001", direction: "debit", amountPaise: 10000, occurredOn: "2026-09-16",
  instrument: "account", last4: "4321", ...over,
});

describe("reconcile — every statement line against the stored payments", () => {
  it("matches by UPI reference first, even when the date is off", () => {
    const r = reconcile([line({})], [txn({ occurredOn: "2026-09-19" })], "4321");
    expect(r.matched).toEqual([{ line: 0, txnId: "t1", by: "ref" }]);
    expect(r.missed).toEqual([]);
  });

  it("falls back to amount, direction and date ±1 day on the same account", () => {
    const r = reconcile(
      [line({ narration: "ATW-512345XXXXXX1234-S1ANSB01-CITY", ref: "0000000000004567", date: "2026-09-19" })],
      [txn({ id: "a", ref: "999", occurredOn: "2026-09-18" })],
      "4321",
    );
    expect(r.matched).toEqual([{ line: 0, txnId: "a", by: "amount" }]);
  });

  it("does not match a payment on another account, another direction or two days away", () => {
    const l = line({ ref: "", narration: "NEFT DR-SAMPLE" });
    const r = reconcile([l], [
      txn({ id: "card", ref: "1", instrument: "card", last4: "8765" }),
      txn({ id: "credit", ref: "2", direction: "credit" }),
      txn({ id: "far", ref: "3", occurredOn: "2026-09-18" }),
    ], "4321");
    expect(r.matched).toEqual([]);
    expect(r.missed).toEqual([0]);
  });

  it("uses each stored payment once, and keeps reference matches from being taken by amount", () => {
    const r = reconcile(
      [line({ ref: "", narration: "ATW-1" }), line({})],
      [txn({ id: "only" })],
      "4321",
    );
    expect(r.matched).toEqual([{ line: 1, txnId: "only", by: "ref" }]);
    expect(r.missed).toEqual([0]);
  });

  it("picks the closest date when two payments fit by amount", () => {
    const r = reconcile(
      [line({ ref: "", narration: "ATW-1", date: "2026-09-17" })],
      [txn({ id: "before", ref: "8", occurredOn: "2026-09-16" }), txn({ id: "same", ref: "9", occurredOn: "2026-09-17" })],
      "4321",
    );
    expect(r.matched[0].txnId).toBe("same");
  });

  it("lists stored account payments inside the statement's dates that it never shows", () => {
    const r = reconcile(
      [line({}), line({ date: "2026-09-20", ref: "0000600000000002", narration: "UPI-Y-Y@YBL-B-600000000002-UPI" })],
      [txn({}), txn({ id: "ghost", ref: "600000000077", occurredOn: "2026-09-18" }), txn({ id: "later", ref: "6", occurredOn: "2026-10-01" })],
      "4321",
    );
    expect(r.extra).toEqual(["ghost"]);
    expect(r.missed).toEqual([1]);
  });
});
