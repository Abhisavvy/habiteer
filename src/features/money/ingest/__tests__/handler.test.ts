import { describe, it, expect, beforeEach } from "vitest";
import { createHash } from "node:crypto";
import { handleIngest, ingestMessage, sha256Hex, WITHHELD_BODY, type IngestStore, type PayeePatch, type TransactionRow, type UnparsedRow } from "../handler";
import type { PayeeRule } from "../rules";
import { matchKeys } from "../../parse";

const TOKEN = "a".repeat(64);
const TOKEN_HASH = createHash("sha256").update(TOKEN).digest("hex");
const USER = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-15T10:00:00Z");
const DAY_MS = 86_400_000;

/** In-memory IngestStore that records every call, so tests can assert what was (not) written. */
class FakeStore implements IngestStore {
  tokens = new Map<string, "ok" | "revoked" | "limited">([[TOKEN_HASH, "ok"]]);
  rules: PayeeRule[] = [];
  txns: (TransactionRow & { id: string })[] = [];
  unparsed: UnparsedRow[] = [];
  calls: string[] = [];
  forceConflict = false;
  /** Simulates a concurrent insert: the next findTransaction misses this row, then the insert conflicts on it. */
  raceRow: (TransactionRow & { id: string }) | null = null;

  async touchToken(hash: string) {
    this.calls.push("touchToken");
    const s = this.tokens.get(hash);
    if (!s) return { status: "unknown" as const };
    return s === "ok" ? { status: "ok" as const, userId: USER } : { status: s };
  }
  async findRules(_userId: string, keys: string[]) {
    this.calls.push("findRules");
    return this.rules.filter((r) => keys.includes(r.matchKey));
  }
  async findTransaction(userId: string, ref: string, direction: "debit" | "credit") {
    this.calls.push("findTransaction");
    const t = this.txns.find((x) => x.userId === userId && x.ref === ref && x.direction === direction);
    return t ? { id: t.id, payeeRaw: t.payeeRaw, status: t.status, matchKeys: t.matchKeys } : null;
  }
  async insertTransaction(row: TransactionRow) {
    this.calls.push("insertTransaction");
    if (this.raceRow) {
      this.txns.push(this.raceRow);
      this.raceRow = null;
      return "conflict" as const;
    }
    if (this.forceConflict) return "conflict" as const;
    this.txns.push({ ...row, id: `t${this.txns.length + 1}` });
    return "inserted" as const;
  }
  async updatePayee(id: string, patch: PayeePatch) {
    this.calls.push("updatePayee");
    Object.assign(this.txns.find((x) => x.id === id)!, patch);
  }
  async insertUnparsed(row: UnparsedRow) {
    this.calls.push("insertUnparsed");
    this.unparsed.push(row);
  }
}

const SMS_SENT = "Sent Rs.24.00\nFrom HDFC Bank A/C *4321\nTo SAMPLE STALL\nOn 15/12/26\nRef 600000000017\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808";
const SMS_CARD = "Txn Rs.489.00\nOn HDFC Bank Card 8765\nAt *LINE@ybl\nby UPI 600000000777\nOn 02-12\nNot You?\nCall 18002586161/SMS BLOCK CC 8765 to 7308080808";
const EMAIL_CARD =
  "Transaction Details:\nRs.489.00 has been debited from your RuPay Credit Card (ending 8765)\nPaid to *******LINE@ybl\nDate: 02-12-26\nUPI Transaction Reference Number: 600000000777";
const SMS_REFUND =
  "Alert! Rs. 489 refunded by UPICC-02-12-2026-600000000777 on 05/DEC/2026 & adjusted against HDFC Bank Credit Card 8765 View updated balance here:https://1.hdfc.bank.in/HDFCBK/s/abcd1234";

const sms = (body: string, receivedAt = "2026-12-15T13:31:00+05:30") => ({ source: "sms", sender: "AD-HDFCBK-T", body, receivedAt });
const email = (body: string, receivedAt = "2026-12-02T16:45:00+05:30") => ({
  source: "email", sender: "HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>", body, receivedAt,
});

let store: FakeStore;
beforeEach(() => {
  store = new FakeStore();
});
const run = (body: unknown, token = TOKEN) => handleIngest({ token, body, now: NOW }, store);

describe("sha256Hex", () => {
  it("matches the standard SHA-256 test vector", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("auth and limits", () => {
  it.each(["", "short", "A".repeat(64), "g".repeat(64)])("rejects a malformed token %j without touching the store", async (token) => {
    const res = await run(sms(SMS_SENT), token);
    expect(res).toEqual({ httpStatus: 401, payload: { status: "unauthorized" } });
    expect(store.calls).toEqual([]);
  });

  it("rejects an unknown token", async () => {
    expect((await run(sms(SMS_SENT), "b".repeat(64))).httpStatus).toBe(401);
  });

  it("rejects a revoked token", async () => {
    store.tokens.set(TOKEN_HASH, "revoked");
    expect((await run(sms(SMS_SENT))).payload.status).toBe("unauthorized");
  });

  it("returns 429 over the hourly limit", async () => {
    store.tokens.set(TOKEN_HASH, "limited");
    expect(await run(sms(SMS_SENT))).toEqual({ httpStatus: 429, payload: { status: "rate_limited" } });
  });
});

describe("request validation", () => {
  it.each([
    ["not an object", "hello"],
    ["missing source", { sender: "AD-HDFCBK-T", body: "x" }],
    ["unknown source", { source: "fax", sender: "AD-HDFCBK-T", body: "x" }],
    ["missing body", { source: "sms", sender: "AD-HDFCBK-T" }],
    ["empty body", { source: "sms", sender: "AD-HDFCBK-T", body: "" }],
    ["body over 20,000 chars", { source: "sms", sender: "AD-HDFCBK-T", body: "x".repeat(20_001) }],
    ["sender over 200 chars", { source: "sms", sender: "x".repeat(201), body: "x" }],
    ["unparseable receivedAt", { source: "sms", sender: "AD-HDFCBK-T", body: "x", receivedAt: "yesterday" }],
  ])("rejects %s", async (_name, body) => {
    expect(await run(body)).toEqual({ httpStatus: 400, payload: { status: "bad_request" } });
    expect(store.calls.filter((c) => c.startsWith("insert"))).toEqual([]);
  });
});

describe("what never gets stored", () => {
  it("withholds an OTP: no transaction, and the kept record has no text from the message", async () => {
    const res = await run(sms("482913 is your OTP for txn of INR 1,250.00"));
    expect(res.payload.status).toBe("dropped");
    expect(store.txns).toEqual([]);
    expect(store.unparsed).toHaveLength(1);
    expect(store.unparsed[0].body).toBe(WITHHELD_BODY);
    expect(JSON.stringify(store.unparsed)).not.toContain("482913");
  });

  it("stores a real alert whose footer mentions OTPs, without the footer", async () => {
    const body = `${EMAIL_CARD}\n\nImportant Note:\nNever share your OTP, PIN or password. Call 1800 1600.`;
    expect((await run(email(body))).payload.status).toBe("stored");
    expect(store.txns[0].rawBody).not.toMatch(/otp|password/i);
    expect(store.txns[0].rawBody).toContain("600000000777");
  });

  it("rejects a sender off the allowlist without storing anything", async () => {
    const res = await run({ ...sms(SMS_SENT), sender: "VM-SPAMMR" });
    expect(res.payload.status).toBe("rejected_sender");
    expect(store.txns).toEqual([]);
    expect(store.unparsed).toEqual([]);
  });

  it("stores nothing for a declined payment", async () => {
    const res = await run(sms("UPI Transaction Declined for your HDFC Bank account ending 4321 for security reasons."));
    expect(res.payload.status).toBe("ignored");
    expect(store.txns).toEqual([]);
  });

  it("stores nothing for an upcoming autopay notice", async () => {
    const res = await run(sms("E-Mandate!\nRs.399.00 will be deducted on\n13/11/26, 00:00:00\nFor OpenAI LLC mandate\nUMN abc@ybl"));
    expect(res.payload.status).toBe("upcoming");
    expect(store.txns).toEqual([]);
  });
});

describe("unknown formats", () => {
  it("keeps an HDFC message no parser knows, expiring 30 days from now", async () => {
    const res = await run(sms("Dear Customer, your cheque book has been dispatched."));
    expect(res.payload.status).toBe("unparsed");
    expect(store.unparsed).toEqual([
      {
        userId: USER, source: "sms", sender: "AD-HDFCBK-T", body: "Dear Customer, your cheque book has been dispatched.",
        receivedAt: "2026-12-15T13:31:00+05:30", expiresAt: new Date(NOW.getTime() + 30 * DAY_MS).toISOString(),
      },
    ]);
  });
});

describe("storing payments", () => {
  it("stores a new debit as a private inbox row", async () => {
    const res = await run(sms(SMS_SENT));
    expect(res).toEqual({ httpStatus: 200, payload: { status: "stored" } });
    expect(store.txns).toHaveLength(1);
    expect(store.txns[0]).toMatchObject({
      userId: USER, direction: "debit", amountPaise: 2400, occurredOn: "2026-12-15", dateApprox: false,
      instrument: "account", last4: "4321", channel: "upi", payeeRaw: "SAMPLE STALL", payeeKey: "name:sample stall",
      categoryId: null, status: "inbox", visibility: "private", source: "sms", ref: "600000000017",
      refundOfRef: null,
      rawBody: "Sent Rs.24.00 From HDFC Bank A/C *4321 To SAMPLE STALL On 15/12/26 Ref 600000000017",
      rawExpiresAt: new Date(NOW.getTime() + 30 * DAY_MS).toISOString(),
      receivedAt: "2026-12-15T13:31:00+05:30",
    });
  });

  it("files a payment under its payee rule's category as confirmed", async () => {
    store.rules.push({ matchKey: "name:sample stall", categoryId: "cat-shop", isTransfer: false, appliesTo: "any" });
    await run(sms(SMS_SENT));
    expect(store.txns[0]).toMatchObject({ categoryId: "cat-shop", status: "confirmed" });
  });

  it("marks a payment as a transfer when its rule says so", async () => {
    store.rules.push({ matchKey: "name:sample stall", categoryId: null, isTransfer: true, appliesTo: "any" });
    await run(sms(SMS_SENT));
    expect(store.txns[0]).toMatchObject({ status: "transfer" });
  });

  it("uses the request time when receivedAt is missing", async () => {
    const { receivedAt: _r, ...noTime } = sms(SMS_SENT);
    await run(noTime);
    expect(store.txns[0].receivedAt).toBe(NOW.toISOString());
  });
});

describe("one payment, two alerts", () => {
  it("SMS then email: one row, and the email's more specific payee wins", async () => {
    expect((await run(sms(SMS_CARD, "2026-12-02T16:45:00+05:30"))).payload.status).toBe("stored");
    expect((await run(email(EMAIL_CARD))).payload.status).toBe("duplicate");
    expect(store.txns).toHaveLength(1);
    expect(store.txns[0]).toMatchObject({ payeeRaw: "*******LINE@ybl", payeeKey: "mask:7:line@ybl", source: "sms" });
  });

  it("email then SMS: one row, the SMS does not downgrade the payee, and its key is added", async () => {
    await run(email(EMAIL_CARD));
    expect((await run(sms(SMS_CARD, "2026-12-02T16:45:00+05:30"))).payload.status).toBe("duplicate");
    expect(store.txns).toHaveLength(1);
    expect(store.txns[0]).toMatchObject({ payeeRaw: "*******LINE@ybl", payeeKey: "mask:7:line@ybl" });
    expect(store.txns[0].matchKeys).toEqual(["mask:7:line@ybl", "mask:?:line@ybl"]);
  });

  it("a refund carrying the original ref lands as its own credit row", async () => {
    await run(sms(SMS_CARD, "2026-12-02T16:45:00+05:30"));
    expect((await run(sms(SMS_REFUND, "2026-12-06T17:20:00+05:30"))).payload.status).toBe("stored");
    expect(store.txns.map((t) => [t.direction, t.ref, t.refundOfRef])).toEqual([
      ["debit", "600000000777", null],
      ["credit", "refund:600000000777:2026-12-05:48900", "600000000777"],
    ]);
  });

  it("treats a concurrent insert of the same payment as a duplicate", async () => {
    store.forceConflict = true;
    expect((await run(sms(SMS_SENT))).payload.status).toBe("duplicate");
  });

  it("still upgrades the payee when the SMS row is inserted concurrently", async () => {
    store.raceRow = {
      id: "race", userId: USER, direction: "debit", amountPaise: 48900, occurredOn: "2026-12-02", dateApprox: false,
      instrument: "card", last4: "8765", channel: "card_upi", payeeRaw: "*LINE@ybl", payeeKey: "mask:?:line@ybl",
      matchKeys: ["mask:?:line@ybl"], categoryId: null, status: "inbox", visibility: "private", source: "sms", ref: "600000000777", refundOfRef: null,
      rawBody: "x", rawExpiresAt: NOW.toISOString(), receivedAt: NOW.toISOString(),
    };
    expect((await run(email(EMAIL_CARD))).payload.status).toBe("duplicate");
    expect(store.txns).toHaveLength(1);
    expect(store.txns[0]).toMatchObject({ payeeRaw: "*******LINE@ybl", payeeKey: "mask:7:line@ybl" });
  });

  it("files an inbox row under a rule once the payee upgrade makes the rule match", async () => {
    store.rules.push({ matchKey: "mask:7:line@ybl", categoryId: "cat-delivery", isTransfer: false, appliesTo: "any" });
    await run(sms(SMS_CARD, "2026-12-02T16:45:00+05:30"));
    expect(store.txns[0]).toMatchObject({ status: "inbox", categoryId: null });
    await run(email(EMAIL_CARD));
    expect(store.txns[0]).toMatchObject({ status: "confirmed", categoryId: "cat-delivery", payeeKey: "mask:7:line@ybl" });
  });

  it("does not touch the category of a row that is already filed", async () => {
    store.rules.push({ matchKey: "mask:7:line@ybl", categoryId: "cat-delivery", isTransfer: false, appliesTo: "any" });
    await run(sms(SMS_CARD, "2026-12-02T16:45:00+05:30"));
    store.txns[0].status = "confirmed";
    store.txns[0].categoryId = "cat-chosen-by-hand";
    await run(email(EMAIL_CARD));
    expect(store.txns[0]).toMatchObject({ categoryId: "cat-chosen-by-hand", payeeKey: "mask:7:line@ybl" });
  });
});

const SMS_SAVINGS = "Sent Rs.139.00\nFrom HDFC Bank A/C *4321\nTo Sample Sweets\nOn 16/09/26\nRef 600000000201\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808";
const EMAIL_SAVINGS =
  "Greetings from HDFC Bank!\n\nRs.139.00 is debited from your account ending 4321 towards VPA \npaytmqr1example@ptys (Sample Sweets) on 16-09-26.\n\nUPI transaction reference no.: 600000000201.";

describe("savings-account payments: SMS and email of one payment", () => {
  it("SMS then email: the email's full UPI ID replaces the SMS name", async () => {
    await run(sms(SMS_SAVINGS, "2026-09-16T09:41:00+05:30"));
    expect((await run(email(EMAIL_SAVINGS, "2026-09-16T09:42:00+05:30"))).payload.status).toBe("duplicate");
    expect(store.txns).toHaveLength(1);
    expect(store.txns[0]).toMatchObject({ payeeRaw: "paytmqr1example@ptys (Sample Sweets)", payeeKey: "vpa:paytmqr1example@ptys" });
  });

  it("email then SMS: the SMS name does not replace the UPI ID", async () => {
    await run(email(EMAIL_SAVINGS, "2026-09-16T09:42:00+05:30"));
    await run(sms(SMS_SAVINGS, "2026-09-16T09:41:00+05:30"));
    expect(store.txns).toHaveLength(1);
    expect(store.txns[0].payeeKey).toBe("vpa:paytmqr1example@ptys");
    expect(store.txns[0].payeeRaw).toBe("paytmqr1example@ptys (Sample Sweets)");
  });

  it("files the merged row when a rule exists for the UPI ID", async () => {
    store.rules.push({ matchKey: "vpa:paytmqr1example@ptys", categoryId: "cat-snacks", isTransfer: false, appliesTo: "any" });
    await run(sms(SMS_SAVINGS, "2026-09-16T09:41:00+05:30"));
    await run(email(EMAIL_SAVINGS, "2026-09-16T09:42:00+05:30"));
    expect(store.txns[0]).toMatchObject({ categoryId: "cat-snacks", status: "confirmed" });
  });
});

describe("ingestMessage — the storing step without the token check (used by the replay script)", () => {
  const msg = { source: "email" as const, sender: "HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>", body: EMAIL_SAVINGS, receivedAt: "2026-09-16T09:42:00+05:30" };

  it("stores a recognised alert for the given user without touching any token", async () => {
    expect(await ingestMessage(USER, msg, NOW, store)).toBe("stored");
    expect(store.txns[0]).toMatchObject({ userId: USER, ref: "600000000201" });
    expect(store.calls).not.toContain("touchToken");
  });

  it("can report an unknown format without writing a second unparsed row", async () => {
    const unknown = { ...msg, body: "Something new from the bank" };
    expect(await ingestMessage(USER, unknown, NOW, store, { keepUnparsed: false })).toBe("unparsed");
    expect(store.unparsed).toHaveLength(0);
  });

  it("refuses a sender off the allowlist", async () => {
    expect(await ingestMessage(USER, { ...msg, sender: "spam@example.com" }, NOW, store)).toBe("rejected_sender");
    expect(store.txns).toHaveLength(0);
  });
});

describe("one payee, many IDs: rules match on every identity key", () => {
  const CARD_PLAIN = (ref: string) =>
    `Transaction Details:Rs.60.00* has been *debited* from your *RuPay Credit \nCard (ending 8765)*\nPaid to ************mple@ptys*\nDate: \n\n\n*16-12-26UPI Transaction Reference Number: ${ref}Important Note:*`;

  it("stores all keys for a payment, most specific first", async () => {
    await run(email(EMAIL_SAVINGS, "2026-09-16T09:42:00+05:30"));
    expect(store.txns[0].matchKeys).toEqual(["vpa:paytmqr1example@ptys", "mask:11:mple@ptys", "name:sample sweets"]);
  });

  it("a rule made from the account payment files the same shop's card payment", async () => {
    store.rules.push({ matchKey: "mask:11:mple@ptys", categoryId: "cat-snacks", isTransfer: false, appliesTo: "any" });
    await run(email(CARD_PLAIN("600000000901"), "2026-12-16T09:00:00+05:30"));
    expect(store.txns[0]).toMatchObject({ channel: "card_upi", categoryId: "cat-snacks", status: "confirmed" });
  });

  it("a name rule files the SMS of a payee seen before only by email", async () => {
    store.rules.push({ matchKey: "name:sample sweets", categoryId: "cat-snacks", isTransfer: false, appliesTo: "any" });
    await run(sms(SMS_SAVINGS, "2026-09-16T09:41:00+05:30"));
    expect(store.txns[0]).toMatchObject({ status: "confirmed", categoryId: "cat-snacks" });
  });

  it("the most specific rule wins when several match", async () => {
    store.rules.push({ matchKey: "name:sample sweets", categoryId: "cat-name", isTransfer: false, appliesTo: "any" });
    store.rules.push({ matchKey: "vpa:paytmqr1example@ptys", categoryId: "cat-exact", isTransfer: false, appliesTo: "any" });
    await run(email(EMAIL_SAVINGS, "2026-09-16T09:42:00+05:30"));
    expect(store.txns[0].categoryId).toBe("cat-exact");
  });
});

describe("rules by direction: income rules only file money coming in", () => {
  const PAYEE = "ACME GAMES PRIVATE LIMITED-PAYROLL";
  const NEFT_IN =
    "Update! INR 1,05,000.00 deposited in HDFC Bank A/c XX4321 on 30-NOV-26 for FT-A2AINT01 - 1000000001 - - " +
    `XXXXXXXXXX0000 - ${PAYEE}.Avl bal INR 1,32,500.50. Cheque deposits in A/C are subject to clearing`;
  const SENT_OUT = `Sent Rs.24.00\nFrom HDFC Bank A/C *4321\nTo ${PAYEE}\nOn 15/12/26\nRef 600000000099\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808`;
  const keys = matchKeys(PAYEE, "sms");

  it("files a credit by its payee's credit rule", async () => {
    store.rules.push({ matchKey: keys[0], categoryId: "cat-salary", isTransfer: false, appliesTo: "credit" });
    await run(sms(NEFT_IN, "2026-11-30T18:00:00+05:30"));
    expect(store.txns[0]).toMatchObject({ direction: "credit", categoryId: "cat-salary", status: "confirmed" });
  });

  it("leaves a debit in the inbox when its payee only has a credit rule", async () => {
    store.rules.push({ matchKey: keys[0], categoryId: "cat-salary", isTransfer: false, appliesTo: "credit" });
    await run(sms(SENT_OUT));
    expect(store.txns[0]).toMatchObject({ direction: "debit", categoryId: null, status: "inbox" });
  });

  it("prefers the credit rule over the payee's spending rule for a credit", async () => {
    store.rules.push({ matchKey: keys[0], categoryId: "cat-food", isTransfer: false, appliesTo: "any" });
    store.rules.push({ matchKey: keys[0], categoryId: "cat-salary", isTransfer: false, appliesTo: "credit" });
    await run(sms(NEFT_IN, "2026-11-30T18:00:00+05:30"));
    expect(store.txns[0].categoryId).toBe("cat-salary");
    await run(sms(SENT_OUT));
    expect(store.txns[1].categoryId).toBe("cat-food");
  });
});
