import { describe, expect, it } from "vitest";
import { endOfDayIST, moneyToday, settledBalance, type BalanceTxn, type KnownBalance } from "../balance";

describe("moneyToday — the money day is India's day, like payments and the server", () => {
  it("is already tomorrow in India at 00:30 IST, while UTC is still on yesterday", () => {
    expect(moneyToday(new Date("2026-12-15T19:00:00Z"))).toBe("2026-12-16");
  });

  it("turns at midnight IST, not at 5:30 am", () => {
    expect(moneyToday(new Date("2026-12-16T18:29:59Z"))).toBe("2026-12-16");
    expect(moneyToday(new Date("2026-12-16T18:30:00Z"))).toBe("2026-12-17");
  });

  it("is the 1st of the new month from midnight IST", () => {
    expect(moneyToday(new Date("2026-11-30T20:00:00Z"))).toBe("2026-12-01");
  });
});

const known: KnownBalance = {
  last4: "4321", balancePaise: 1_000_000, asOf: endOfDayIST("2026-11-30"), source: "statement", expectedPaise: null, coveredFrom: null,
};
const spent: BalanceTxn = {
  id: "a", direction: "debit", amountPaise: 50_000, instrument: "account", last4: "4321", occurredOn: "2026-12-05",
  receivedAt: "2026-12-05T06:00:00Z", status: "confirmed", source: "email",
};

describe("settledBalance — no figure until the payments since the known balance are in", () => {
  it("is null while the payments are still loading, not the known balance alone", () => {
    expect(settledBalance(known, undefined, false)).toBeNull();
  });

  it("is null when the payments failed to load", () => {
    expect(settledBalance(known, [], false)).toBeNull();
  });

  it("is the known balance plus payments since, once they are in", () => {
    expect(settledBalance(known, [spent], true)?.balancePaise).toBe(950_000);
  });

  it("is null without a known balance", () => {
    expect(settledBalance(null, [spent], true)).toBeNull();
  });
});
