import { describe, it, expect } from "vitest";
import { HDFC_SMS } from "./fixtures/hdfc-sms";
import { parseMessage } from "../index";
import { withoutEvidence } from "./helpers";

describe("parseMessage — HDFC SMS", () => {
  it.each(HDFC_SMS.map((f) => [f.id, f] as const))("%s", (_id, f) => {
    const result = parseMessage({ source: "sms", sender: f.sender, body: f.body, receivedAt: f.receivedAt });
    expect(withoutEvidence(result)).toEqual(f.expect);
  });

  it("returns null for an HDFC message in a format it does not know", () => {
    const result = parseMessage({
      source: "sms",
      sender: "AX-HDFCBK-S",
      body: "Dear Customer, your cheque book has been dispatched via courier. Track it at hdfc.bank.in",
      receivedAt: "2026-12-10T10:00:00+05:30",
    });
    expect(result).toBeNull();
  });

  it("keeps only the payment text as evidence when a payment SMS also mentions a password", () => {
    const result = parseMessage({
      source: "sms",
      sender: "AD-HDFCBK-T",
      body: "Sent Rs.500.00 From HDFC Bank A/C *4321 To SOMEONE On 01/12/26 Ref 600000000999 — never share your password",
      receivedAt: "2026-12-01T10:00:00+05:30",
    });
    expect(result).toMatchObject({ kind: "debit", amountPaise: 50000, ref: "600000000999" });
    expect(result && "evidence" in result ? result.evidence : "").toBe(
      "Sent Rs.500.00 From HDFC Bank A/C *4321 To SOMEONE On 01/12/26 Ref 600000000999",
    );
  });

  it("drops an unrecognised message that carries an OTP", () => {
    const result = parseMessage({
      source: "sms", sender: "AD-HDFCBK-T", body: "OTP482913 for your txn. Valid 5 mins.", receivedAt: "2026-12-01T10:00:00+05:30",
    });
    expect(result).toEqual({ kind: "ignore", reason: "otp" });
  });

  it("still parses a payment SMS that has a bank notice appended", () => {
    const result = parseMessage({
      source: "sms",
      sender: "AD-HDFCBK-T",
      body: "Sent Rs.24.00\nFrom HDFC Bank A/C *4321\nTo SAMPLE STALL\nOn 15/12/26\nRef 600000000017\nHDFC Bank will stop UPI SMS alerts up to Rs.500 from 1 Jan 2027.",
      receivedAt: "2026-12-15T13:31:00+05:30",
    });
    expect(result).toMatchObject({ kind: "debit", amountPaise: 2400, ref: "600000000017" });
  });

  it("returns null for a zero amount instead of booking it", () => {
    const result = parseMessage({
      source: "sms",
      sender: "AD-HDFCBK-T",
      body: "Sent Rs.0.00\nFrom HDFC Bank A/C *4321\nTo SAMPLE STALL\nOn 15/12/26\nRef 600000000017",
      receivedAt: "2026-12-15T13:31:00+05:30",
    });
    expect(result).toBeNull();
  });

  it("gives two partial refunds of one payment different refs", () => {
    const refund = (amount: string, on: string) =>
      parseMessage({
        source: "sms",
        sender: "AX-HDFCBK-S",
        body: `Alert! Rs. ${amount} refunded by UPICC-04-12-2026-600000000038 on ${on} & adjusted against HDFC Bank Credit Card 8765`,
        receivedAt: "2026-12-08T10:00:00+05:30",
      });
    const a = refund("100", "05/DEC/2026");
    const b = refund("134", "07/DEC/2026");
    expect(a && "ref" in a ? a.ref : "").not.toBe(b && "ref" in b ? b.ref : "");
    expect(a).toMatchObject({ refundOf: { ref: "600000000038", on: "2026-12-04" } });
    expect(b).toMatchObject({ refundOf: { ref: "600000000038", on: "2026-12-04" } });
  });
});
