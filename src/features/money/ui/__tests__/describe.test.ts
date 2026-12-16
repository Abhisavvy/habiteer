import { describe, expect, it } from "vitest";
import { addDays, formatMonth, formatWhen, paidFrom, parseRupeesInput, sourceLabel, validDay } from "../describe";

describe("formatWhen — when a payment happened", () => {
  const alert = { source: "email", occurredOn: "2026-12-16", receivedAt: "2026-12-16T16:13:00+00:00" };

  it("shows the alert's arrival time in IST when it lands on the payment's date", () => {
    expect(formatWhen(alert, "2026-12-16")).toBe("Wed 16 Dec, 9:43 pm");
    expect(formatWhen({ ...alert, receivedAt: "2026-12-16T03:35:00Z" }, "2026-12-16")).toBe("Wed 16 Dec, 9:05 am");
    expect(formatWhen({ ...alert, receivedAt: "2026-12-15T18:40:00Z" }, "2026-12-16")).toBe("Wed 16 Dec, 12:10 am");
  });

  it("shows the date alone when the alert came on another day, or there is no alert", () => {
    expect(formatWhen({ ...alert, receivedAt: "2026-12-16T19:00:00Z" }, "2026-12-16")).toBe("Wed 16 Dec");
    expect(formatWhen({ source: "statement", occurredOn: "2026-12-16", receivedAt: "2026-12-16T16:13:00Z" }, "2026-12-16")).toBe("Wed 16 Dec");
    expect(formatWhen({ source: "manual", occurredOn: "2026-12-16", receivedAt: null }, "2026-12-16")).toBe("Wed 16 Dec");
  });

  it("adds the year for another year", () => {
    expect(formatWhen({ source: "sheet", occurredOn: "2025-03-02", receivedAt: null }, "2026-12-16")).toBe("Sun 2 Mar 2025");
  });
});

describe("paidFrom — which card or account", () => {
  it("names the instrument and the way it was paid", () => {
    expect(paidFrom({ instrument: "card", last4: "8765", channel: "card_upi" })).toBe("Card ending 8765 · UPI");
    expect(paidFrom({ instrument: "account", last4: "4321", channel: "upi" })).toBe("Account ending 4321 · UPI");
    expect(paidFrom({ instrument: "account", last4: "4321", channel: "neft" })).toBe("Account ending 4321 · bank transfer");
    expect(paidFrom({ instrument: "cash", last4: null, channel: "manual" })).toBe("Cash");
    expect(paidFrom({ instrument: "unknown", last4: null, channel: "sheet" })).toBe("Not recorded");
  });
});

describe("sourceLabel — where the record came from", () => {
  it("says it plainly", () => {
    expect(sourceLabel("email")).toBe("HDFC email alert");
    expect(sourceLabel("sms")).toBe("HDFC SMS");
    expect(sourceLabel("statement")).toBe("Bank statement");
    expect(sourceLabel("manual")).toBe("Added by you");
    expect(sourceLabel("sheet")).toBe("Old expense sheet");
  });
});


describe("parseRupeesInput — the amount box", () => {
  it("reads rupees with commas and up to two decimals as paise", () => {
    expect(parseRupeesInput("250")).toBe(25000);
    expect(parseRupeesInput(" 1,05,000.5 ")).toBe(10500050);
    expect(parseRupeesInput("₹99.99")).toBe(9999);
  });
  it("refuses zero, negatives, three decimals and words", () => {
    for (const bad of ["", "0", "-5", "1.234", "ten", "1e3"]) expect(parseRupeesInput(bad)).toBeNull();
  });
});

describe("addDays and validDay — the date chips and box", () => {
  it("moves across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("accepts real dates from 2020 to tomorrow only", () => {
    expect(validDay("2026-12-16", "2026-12-16")).toBe(true);
    expect(validDay("2026-12-17", "2026-12-16")).toBe(true);
    expect(validDay("2026-12-18", "2026-12-16")).toBe(false);
    expect(validDay("2026-02-30", "2026-12-16")).toBe(false);
    expect(validDay("2019-12-31", "2026-12-16")).toBe(false);
    expect(validDay("16/12/2026", "2026-12-16")).toBe(false);
  });
});

describe("formatMonth", () => {
  it("writes a month short or long", () => {
    expect(formatMonth("2026-12")).toBe("Dec 2026");
    expect(formatMonth("2026-11", "short")).toBe("Nov");
  });
});
