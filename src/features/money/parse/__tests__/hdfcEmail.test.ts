import { describe, it, expect } from "vitest";
import { HDFC_CARD_PLAIN_EMAIL, HDFC_EMAIL, HDFC_NOT_ALERTS, HDFC_SAVINGS_EMAIL } from "./fixtures/hdfc-email";
import { parseMessage } from "../index";
import { withoutEvidence } from "./helpers";

describe("parseMessage — HDFC alert email", () => {
  it.each(HDFC_EMAIL.map((f) => [f.id, f] as const))("%s", (_id, f) => {
    const result = parseMessage({
      source: "email",
      sender: "HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>",
      body: f.body,
      receivedAt: f.receivedAt,
    });
    expect(withoutEvidence(result)).toEqual(f.expect);
  });

  it("parses an alert whose footer warns about OTPs, and keeps the footer out of the evidence", () => {
    const body = [
      "Dear Customer,", "", "Transaction Details:",
      "Rs.100.00 has been debited from your RuPay Credit Card (ending 8765)",
      "Paid to ******7731@ybl", "Date: 12-12-26", "UPI Transaction Reference Number: 600000000101", "",
      "Important Note:", "Never share your OTP, PIN, CVV or password with anyone. Call 1800 1600 / 1800 2600.",
    ].join("\n");
    const result = parseMessage({ source: "email", sender: "HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>", body, receivedAt: "2026-12-12T12:00:00+05:30" });
    expect(result).toMatchObject({ kind: "debit", amountPaise: 10000, ref: "600000000101" });
    const evidence = result && "evidence" in result ? result.evidence : "";
    expect(evidence).toContain("600000000101");
    expect(evidence).not.toMatch(/otp|password/i);
  });

  it("returns null for a promotional HDFC email", () => {
    const result = parseMessage({
      source: "email",
      sender: "HDFC Bank <offers@hdfcbank.bank.in>",
      body: "Festive Treats are here! Go big with 10,000+ offers on Loans, Cards and Accounts. Explore now.",
      receivedAt: "2026-12-10T10:00:00+05:30",
    });
    expect(result).toBeNull();
  });

  it("drops an email that mentions a password", () => {
    const result = parseMessage({
      source: "email",
      sender: "HDFC Bank <alerts@hdfcbank.bank.in>",
      body: "Your NetBanking password was changed on 10-12-26. If this was not you, call us.",
      receivedAt: "2026-12-10T10:00:00+05:30",
    });
    expect(result).toEqual({ kind: "ignore", reason: "otp" });
  });
});

describe("parseMessage — HDFC savings-account alert emails", () => {
  const SENDER = "HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>";

  it.each(HDFC_SAVINGS_EMAIL.map((f) => [f.id, f] as const))("%s", (_id, f) => {
    const result = parseMessage({ source: "email", sender: SENDER, body: f.body, receivedAt: f.receivedAt });
    expect(withoutEvidence(result)).toEqual(f.expect);
  });

  it("keeps only the alert sentence as evidence, never the banner link or the footer", () => {
    const f = HDFC_SAVINGS_EMAIL[0];
    const result = parseMessage({ source: "email", sender: SENDER, body: f.body, receivedAt: f.receivedAt });
    const evidence = result && "evidence" in result ? result.evidence : "";
    expect(evidence).toContain("600000000201");
    expect(evidence).not.toMatch(/https?:|toll free|warm regards/i);
  });

  it("parses a debit email whose footer warns about OTPs", () => {
    const body = HDFC_SAVINGS_EMAIL[0].body + "\nNever share your OTP or password with anyone.";
    const result = parseMessage({ source: "email", sender: SENDER, body, receivedAt: "2026-09-16T09:41:00+05:30" });
    expect(result).toMatchObject({ kind: "debit", ref: "600000000201" });
  });

  it("returns null for a zero-amount debit email", () => {
    const body = HDFC_SAVINGS_EMAIL[0].body.replace("Rs.139.00", "Rs.0.00");
    expect(parseMessage({ source: "email", sender: SENDER, body, receivedAt: "2026-09-16T09:41:00+05:30" })).toBeNull();
  });

  it.each(HDFC_NOT_ALERTS.map((f) => [f.id, f] as const))("ignores the %s email instead of keeping it as unparsed", (_id, f) => {
    const result = parseMessage({ source: "email", sender: f.sender, body: f.body, receivedAt: "2026-09-22T10:00:00+05:30" });
    expect(result).toEqual({ kind: "ignore", reason: "info" });
  });
});

describe("parseMessage — RuPay card alert as Gmail's plain text delivers it", () => {
  const SENDER = "HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>";

  it.each(HDFC_CARD_PLAIN_EMAIL.map((f) => [f.id, f] as const))("%s", (_id, f) => {
    const result = parseMessage({ source: "email", sender: SENDER, body: f.body, receivedAt: f.receivedAt });
    expect(withoutEvidence(result)).toEqual(f.expect);
  });

  it("ends the evidence at the reference number, before the OTP footer", () => {
    const f = HDFC_CARD_PLAIN_EMAIL[0];
    const result = parseMessage({ source: "email", sender: SENDER, body: f.body, receivedAt: f.receivedAt });
    const evidence = result && "evidence" in result ? result.evidence : "";
    expect(evidence).toMatch(/600000000106$/);
    expect(evidence).not.toMatch(/important|otp|password/i);
  });

  it("matches the rendered email's asterisk count: 10 + 1 in plain text is 9 hidden characters", () => {
    const f = HDFC_CARD_PLAIN_EMAIL[0];
    const body = f.body.replace("Paid to *********test@hdfcbank*", "Paid to **********ab1c@ptys*");
    const result = parseMessage({ source: "email", sender: SENDER, body, receivedAt: f.receivedAt });
    expect(result).toMatchObject({ payee: "*********ab1c@ptys" });
  });

  it("leaves an unbolded mask alone, as in the rendered email", () => {
    const f = HDFC_CARD_PLAIN_EMAIL[0];
    const body = f.body.replace("Paid to *********test@hdfcbank*", "Paid to *********ab1c@ptys");
    const result = parseMessage({ source: "email", sender: SENDER, body, receivedAt: f.receivedAt });
    expect(result).toMatchObject({ payee: "*********ab1c@ptys" });
  });

  it("reads a bold but unmasked UPI ID, as older alerts show it, as the full ID", () => {
    const f = HDFC_CARD_PLAIN_EMAIL[0];
    const body = f.body.replace("Paid to *********test@hdfcbank*", "Paid to *paytmqr1example@ptys*");
    const result = parseMessage({ source: "email", sender: SENDER, body, receivedAt: f.receivedAt });
    expect(result).toMatchObject({ payee: "paytmqr1example@ptys" });
  });

  it("reads a plain unmasked UPI ID with no bold", () => {
    const f = HDFC_CARD_PLAIN_EMAIL[0];
    const body = f.body.replace("Paid to *********test@hdfcbank*", "Paid to paytmqr1example@ptys");
    const result = parseMessage({ source: "email", sender: SENDER, body, receivedAt: f.receivedAt });
    expect(result).toMatchObject({ payee: "paytmqr1example@ptys" });
  });
});
