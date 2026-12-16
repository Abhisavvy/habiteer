import { describe, it, expect } from "vitest";
import {
  collapseWhitespace,
  amountToPaise,
  istDateOf,
  dateFromDdMmYy,
  dateFromDdMonYy,
  dateFromDdMonYyyy,
  dateFromDdMmYyyy,
  dateFromDdMm,
} from "../normalize";

describe("collapseWhitespace", () => {
  it("turns line breaks and double spaces into single spaces", () => {
    expect(collapseWhitespace("  Mr R  VENKATESH\nOn  19/06/26 ")).toBe("Mr R VENKATESH On 19/06/26");
  });
});

describe("amountToPaise", () => {
  it.each([
    ["300.14", 30014],
    ["1.00", 100],
    ["234", 23400],
    ["1,05,000.00", 10500000],
    ["1,32,500.50", 13250050],
    ["4500.00", 450000],
    ["1.5", 150],
  ])("%s -> %i paise", (input, paise) => {
    expect(amountToPaise(input)).toBe(paise);
  });

  it.each(["", "abc", "1.2.3", "-5"])("rejects %j", (input) => {
    expect(amountToPaise(input)).toBeNull();
  });
});

describe("istDateOf", () => {
  it("reads the IST calendar date of an IST timestamp", () => {
    expect(istDateOf("2026-11-30T23:59:00+05:30")).toBe("2026-11-30");
  });
  it("moves a late-UTC timestamp into the next IST day", () => {
    expect(istDateOf("2026-11-30T20:00:00Z")).toBe("2026-12-01");
  });
});

describe("date shapes", () => {
  it("dd/mm/yy and dd-mm-yy", () => {
    expect(dateFromDdMmYy("02/09/26")).toBe("2026-09-02");
    expect(dateFromDdMmYy("12-12-26")).toBe("2026-12-12");
  });
  it("dd-MON-yy", () => {
    expect(dateFromDdMonYy("30-NOV-26")).toBe("2026-11-30");
  });
  it("dd/MON/yyyy", () => {
    expect(dateFromDdMonYyyy("05/DEC/2026")).toBe("2026-12-05");
  });
  it("dd-mm-yyyy", () => {
    expect(dateFromDdMmYyyy("04-12-2026")).toBe("2026-12-04");
  });
  it("rejects impossible dates", () => {
    expect(dateFromDdMmYy("31/02/26")).toBeNull();
    expect(dateFromDdMonYy("10-FOO-26")).toBeNull();
  });
});

describe("dateFromDdMm — year taken from the receive time", () => {
  it("uses the receive year for a same-day message", () => {
    expect(dateFromDdMm("23-08", "2026-08-23T23:35:00+05:30")).toBe("2026-08-23");
  });
  it("rolls back a year when the date would land after the receive date", () => {
    expect(dateFromDdMm("31-12", "2027-01-01T00:05:00+05:30")).toBe("2026-12-31");
  });
  it("allows one day of clock skew without rolling back", () => {
    expect(dateFromDdMm("02-12", "2026-12-01T23:59:00+05:30")).toBe("2026-12-02");
  });
});
