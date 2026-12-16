import { describe, it, expect } from "vitest";
import { isSensitive } from "../guard";

describe("isSensitive — messages that must never be stored", () => {
  it.each([
    "482913 is your OTP for txn of INR 1,250.00",
    "Your One Time Password is 1234",
    "Use one-time password 1234 to log in",
    "NetBanking PASSWORD changed",
    "Your passcode for UPI is 9999",
    "otp:1234",
    "OTP482913 for your txn",
    "Your OTPs for today",
    "Your one-time PIN is 4455",
    "Use verification code 556677",
  ])("flags %j", (body) => {
    expect(isSensitive(body)).toBe(true);
  });

  it.each([
    "Sent Rs.83.00 From HDFC Bank A/C *4321 To Mr R VENKATESH On 19/06/26 Ref 600000000005",
    "Txn Rs.247.00 On HDFC Bank Card 8765 At *payu@hdfcban by UPI 600000000021 On 17-11",
    "Update email: https://1.hdfc.bank.in/HDFCBK/a/abcde",
    "Paid to ******7731@ybl",
  ])("lets %j through", (body) => {
    expect(isSensitive(body)).toBe(false);
  });
});
