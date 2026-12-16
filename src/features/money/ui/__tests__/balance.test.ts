import { describe, expect, it } from "vitest";
import {
  accountBalance, asOfLabel, balanceAt, correction, endOfDayIST, istDay, monthEnds, momentOf, type BalanceTxn, type KnownBalance,
} from "../balance";

let n = 0;
const p = (over: Partial<BalanceTxn>): BalanceTxn => ({
  id: `p${++n}`, direction: "debit", amountPaise: 10000, instrument: "account", last4: "4321", occurredOn: "2026-12-05",
  receivedAt: "2026-12-05T06:00:00Z", status: "confirmed", source: "email", ...over,
});
const stmt: KnownBalance = {
  last4: "4321", balancePaise: 10_000_000, asOf: endOfDayIST("2026-11-30"), source: "statement", expectedPaise: null, coveredFrom: "2026-09-16",
};

describe("momentOf — when a payment moved money", () => {
  it("is the alert's time when there is one", () => {
    expect(momentOf(p({ receivedAt: "2026-12-05T06:00:00Z" }))).toBe("2026-12-05T06:00:00.000Z");
  });
  it("is the end of its day in India for a statement or manual row, whatever import time it carries", () => {
    expect(momentOf(p({ receivedAt: null, source: "statement", occurredOn: "2026-11-30" }))).toBe("2026-11-30T18:29:59.000Z");
    expect(momentOf(p({ receivedAt: "2026-12-16T05:00:00Z", source: "statement", occurredOn: "2026-11-30" }))).toBe("2026-11-30T18:29:59.000Z");
    expect(momentOf(p({ receivedAt: "2026-12-16T05:00:00Z", source: "manual", occurredOn: "2026-12-10" }))).toBe("2026-12-10T18:29:59.000Z");
    expect(endOfDayIST("2026-11-30")).toBe("2026-11-30T18:29:59.000Z");
  });
});

describe("accountBalance — the bank balance from the last known one", () => {
  it("adds money in and takes money out after the known balance, transfers too", () => {
    const b = accountBalance(stmt, [
      p({ direction: "credit", amountPaise: 2_500_000, status: "transfer", receivedAt: "2026-12-11T08:00:00Z" }),
      p({ amountPaise: 3_000_000, status: "confirmed", receivedAt: "2026-12-16T13:14:48Z" }),
      p({ amountPaise: 400_000, status: "transfer", receivedAt: "2026-12-13T10:00:00Z" }),
      p({ amountPaise: 5_000, status: "ignored", receivedAt: "2026-12-14T10:00:00Z" }),
    ])!;
    expect(b.inPaise).toBe(2_500_000);
    expect(b.outPaise).toBe(3_405_000);
    expect(b.balancePaise).toBe(10_000_000 + 2_500_000 - 3_405_000);
    expect(b.since.map((t) => t.amountPaise)).toEqual([3_000_000, 5_000, 400_000, 2_500_000]);
  });

  it("leaves out what the known balance already holds, like a statement row on its last day", () => {
    const b = accountBalance(stmt, [
      p({ receivedAt: "2026-12-16T05:00:00Z", source: "statement", occurredOn: "2026-11-30", direction: "credit", amountPaise: 9_000_000 }),
      p({ receivedAt: "2026-11-30T15:30:00Z", occurredOn: "2026-11-30" }),
      p({ receivedAt: "2026-11-30T19:00:00Z", occurredOn: "2026-12-01", amountPaise: 7_000 }),
    ])!;
    expect(b.since).toHaveLength(1);
    expect(b.balancePaise).toBe(10_000_000 - 7_000);
  });

  it("counts only this account: no card purchases, cash or other accounts", () => {
    const b = accountBalance(stmt, [
      p({ instrument: "card", last4: "8765" }),
      p({ instrument: "cash", last4: null }),
      p({ last4: "1111" }),
      p({ last4: null, amountPaise: 2_500 }),
    ])!;
    expect(b.since.map((t) => t.amountPaise)).toEqual([2_500]);
  });

  it("is null with no known balance", () => {
    expect(accountBalance(null, [p({})])).toBeNull();
  });
});

describe("labels and corrections", () => {
  it("gives the Indian calendar day of a moment", () => {
    expect(istDay("2026-11-30T18:29:59.000Z")).toBe("2026-11-30");
    expect(istDay("2026-11-30T19:00:00.000Z")).toBe("2026-12-01");
  });
  it("says when a known balance was true, in Indian time", () => {
    expect(asOfLabel(stmt, "2026-12-16")).toBe("the end of 30 Nov");
    const typed: KnownBalance = { ...stmt, source: "you", asOf: "2026-12-16T13:42:00.000Z" };
    expect(asOfLabel(typed, "2026-12-16")).toBe("today, 7:12 pm");
    expect(asOfLabel(typed, "2026-12-17")).toBe("16 Dec, 7:12 pm");
    expect(asOfLabel({ ...typed, asOf: "2026-12-16T18:45:00.000Z" }, "2026-12-17")).toBe("today, 12:15 am");
  });
  it("finds what a typed balance shows Habiteer missed", () => {
    expect(correction({ ...stmt, source: "you", balancePaise: 5_000_000, expectedPaise: 5_600_000 })).toBe(-600_000);
    expect(correction({ ...stmt, expectedPaise: null })).toBeNull();
  });
});

describe("balanceAt — the balance at any moment", () => {
  const rows = [
    p({ source: "statement", receivedAt: null, occurredOn: "2026-10-31", direction: "credit", amountPaise: 9_000_000 }),
    p({ receivedAt: "2026-11-05T06:00:00Z", occurredOn: "2026-11-05", amountPaise: 1_000_000 }),
    p({ source: "statement", receivedAt: null, occurredOn: "2026-11-30", amountPaise: 200_000 }),
    p({ receivedAt: "2026-12-05T06:00:00Z", amountPaise: 300_000 }),
    p({ receivedAt: "2026-12-12T06:00:00Z", occurredOn: "2026-12-12", amountPaise: 50_000 }),
  ];
  it("runs forward from the last known balance before the moment", () => {
    expect(balanceAt([stmt], rows, endOfDayIST("2026-12-10"))?.balancePaise).toBe(10_000_000 - 300_000);
  });
  it("runs back from a statement balance through the payments it covers", () => {
    // Back from 30 Nov: undo November's payments, including the statement's own 30 Nov row; keep 31 Oct's.
    expect(balanceAt([stmt], rows, endOfDayIST("2026-10-31"))?.balancePaise).toBe(10_000_000 + 1_000_000 + 200_000);
  });
  it("won't run back past the day the stored payments start being complete", () => {
    expect(balanceAt([stmt], rows, endOfDayIST("2026-09-15"))).not.toBeNull();
    expect(balanceAt([stmt], rows, endOfDayIST("2026-09-14"))).toBeNull();
    expect(balanceAt([{ ...stmt, coveredFrom: null }], rows, endOfDayIST("2026-10-31"))).toBeNull();
  });
  it("prefers running forward from an earlier known balance", () => {
    const sep: KnownBalance = { ...stmt, balancePaise: 1_234_500, asOf: endOfDayIST("2026-09-30"), coveredFrom: null };
    expect(balanceAt([stmt, sep], rows, endOfDayIST("2026-10-31"))?.balancePaise).toBe(1_234_500 + 9_000_000);
  });
});

describe("monthEnds — the balance at the end of each month", () => {
  it("gives each month's closing balance and how much it moved", () => {
    const rows = [
      p({ source: "statement", receivedAt: null, occurredOn: "2026-10-15", direction: "credit", amountPaise: 9_000_000 }),
      p({ receivedAt: "2026-11-05T06:00:00Z", occurredOn: "2026-11-05", amountPaise: 1_000_000 }),
    ];
    expect(monthEnds([stmt], rows, ["2026-09", "2026-10", "2026-11"])).toEqual([
      { month: "2026-09", endPaise: 10_000_000 + 1_000_000 - 9_000_000, changePaise: null },
      { month: "2026-10", endPaise: 11_000_000, changePaise: 9_000_000 },
      { month: "2026-11", endPaise: 10_000_000, changePaise: -1_000_000 },
    ]);
  });
  it("leaves out months it can't work out", () => {
    expect(monthEnds([stmt], [], ["2026-08", "2026-09"]).map((e) => e.month)).toEqual(["2026-09"]);
  });
});
