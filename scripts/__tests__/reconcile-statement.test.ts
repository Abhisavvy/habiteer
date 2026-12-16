import { describe, expect, it } from "vitest";
import { closingBalance, missedRow, monthCounts } from "../reconcile-statement";
import type { StatementLine } from "../../src/features/money/statement/hdfcStatement";

const upi: StatementLine = {
  date: "2026-09-20", narration: "UPI-SAMPLE PHARMA-BHARATPE.1@FBPE-FDRL0001382-600000000205-UPI", ref: "0000600000000205",
  direction: "debit", amountPaise: 31850, balancePaise: null,
};
const atm: StatementLine = {
  date: "2026-09-19", narration: "ATW-512345XXXXXX1234-S1ANSB01-SAMPLE CITY", ref: "0000000000004567",
  direction: "debit", amountPaise: 200000, balancePaise: null,
};

describe("missedRow — a missed statement line as a stored payment", () => {
  it("keeps the UPI reference, so a late alert for it merges instead of doubling", () => {
    const r = missedRow(upi, "4321", []);
    expect(r).toMatchObject({
      ref: "600000000205", channel: "upi", instrument: "account", last4: "4321", source: "statement",
      payeeRaw: "bharatpe.1@fbpe (SAMPLE PHARMA)", payeeKey: "vpa:bharatpe.1@fbpe", status: "inbox", categoryId: null,
    });
    expect(r.matchKeys).toEqual(["vpa:bharatpe.1@fbpe", "mask:6:pe.1@fbpe", "name:sample pharma"]);
  });

  it("gives other lines a stable statement reference", () => {
    const a = missedRow(atm, "4321", []);
    expect(a.ref).toMatch(/^stmt:[0-9a-f]{16}$/);
    expect(missedRow(atm, "4321", []).ref).toBe(a.ref);
    expect(a.channel).toBe("manual");
  });

  it("files the line under a rule that one of its keys meets", () => {
    const r = missedRow(upi, "4321", [{ matchKey: "name:sample pharma", categoryId: "c-meds", isTransfer: false, appliesTo: "any" }]);
    expect(r).toMatchObject({ status: "confirmed", categoryId: "c-meds", filedBy: "rule" });
  });

  it("files a missed credit by a credit rule, and leaves a debit that only a credit rule meets", () => {
    const rules = [{ matchKey: "name:sample pharma", categoryId: "c-cashback", isTransfer: false, appliesTo: "credit" as const }];
    expect(missedRow({ ...upi, direction: "credit" }, "4321", rules)).toMatchObject({ status: "confirmed", categoryId: "c-cashback" });
    expect(missedRow(upi, "4321", rules)).toMatchObject({ status: "inbox", categoryId: null, filedBy: null });
  });
});

describe("monthCounts", () => {
  it("counts lines per month, oldest first", () => {
    expect(monthCounts([upi, atm, { ...atm, date: "2026-10-02" }])).toEqual([["2026-09", 2], ["2026-10", 1]]);
  });
});

describe("closingBalance — the statement's last balance, saved as a known balance", () => {
  const lines: StatementLine[] = [
    { ...upi, date: "2026-09-02", balancePaise: 3_000_000 },
    { ...upi, date: "2026-11-30", direction: "credit", amountPaise: 9_000_000, balancePaise: 12_000_000 },
    { ...atm, date: "2026-11-30", balancePaise: 11_800_000 },
    { ...atm, date: "2026-11-30", balancePaise: null },
  ];
  it("takes the last line that prints a balance, at the end of its day in India", () => {
    expect(closingBalance(lines)).toEqual({
      day: "2026-11-30", balancePaise: 11_800_000, asOf: "2026-11-30T18:29:59.000Z", coveredFrom: "2026-09-02",
    });
  });
  it("is covered only from --from on, when that is later than the first line", () => {
    expect(closingBalance(lines, "2026-09-16")?.coveredFrom).toBe("2026-09-16");
    expect(closingBalance(lines, "2026-08-01")?.coveredFrom).toBe("2026-09-02");
  });
  it("is null when no line prints a balance", () => {
    expect(closingBalance([upi, atm])).toBeNull();
  });
});
