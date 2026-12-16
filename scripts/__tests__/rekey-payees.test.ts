import { describe, expect, it } from "vitest";
import { rekeyRows, type RekeyRow, type RuleRow } from "../rekey-payees";

const row = (over: Partial<RekeyRow>): RekeyRow => ({
  id: "t1", userId: "u1", direction: "debit", payeeRaw: "", payeeKey: "", status: "inbox", matchKeys: null, ...over,
});

describe("rekeyRows — identity keys for payments stored before match_keys", () => {
  it("keeps the stored key first and adds the masked form and holder name", () => {
    const { updates } = rekeyRows(
      [row({ payeeRaw: "paytmqr1example@ptys (Sample Sweets)", payeeKey: "vpa:paytmqr1example@ptys" })], [],
    );
    expect(updates).toEqual([
      { id: "t1", matchKeys: ["vpa:paytmqr1example@ptys", "mask:11:mple@ptys", "name:sample sweets"] },
    ]);
  });

  it("reads an SMS mask as an SMS mask, from the stored key", () => {
    const { updates } = rekeyRows([row({ payeeRaw: "*LINE@ybl", payeeKey: "mask:?:line@ybl" })], []);
    expect(updates[0].matchKeys).toEqual(["mask:?:line@ybl"]);
  });

  it("files an inbox payment whose new keys meet an existing rule, the most specific rule first", () => {
    const rules: RuleRow[] = [
      { userId: "u1", matchKey: "name:sample sweets", categoryId: "c-name", isTransfer: false, appliesTo: "any" },
      { userId: "u1", matchKey: "mask:11:mple@ptys", categoryId: "c-mask", isTransfer: false, appliesTo: "any" },
      { userId: "u2", matchKey: "vpa:paytmqr1example@ptys", categoryId: "c-other-user", isTransfer: false, appliesTo: "any" },
    ];
    const { updates } = rekeyRows(
      [row({ payeeRaw: "paytmqr1example@ptys (Sample Sweets)", payeeKey: "vpa:paytmqr1example@ptys" })], rules,
    );
    expect(updates[0]).toMatchObject({ status: "confirmed", categoryId: "c-mask" });
  });

  it("marks a transfer by rule, and never refiles a payment already sorted", () => {
    const rules: RuleRow[] = [{ userId: "u1", matchKey: "name:sample person", categoryId: null, isTransfer: true, appliesTo: "any" }];
    const { updates } = rekeyRows([
      row({ id: "a", payeeRaw: "SAMPLE PERSON", payeeKey: "name:sample person" }),
      row({ id: "b", payeeRaw: "SAMPLE PERSON", payeeKey: "name:sample person", status: "confirmed" }),
    ], rules);
    expect(updates[0]).toMatchObject({ id: "a", status: "transfer", categoryId: null });
    expect(updates[1]).toEqual({ id: "b", matchKeys: ["name:sample person"] });
  });

  it("skips rows already keyed and rows with no payee", () => {
    const { updates, skipped } = rekeyRows([
      row({ id: "a", payeeRaw: "x@ybl", payeeKey: "vpa:x@ybl", matchKeys: ["vpa:x@ybl"] }),
      row({ id: "b" }),
    ], []);
    expect(updates).toEqual([]);
    expect(skipped).toBe(2);
  });

  it("files an inbox credit by its credit rule, and never a debit", () => {
    const rules: RuleRow[] = [
      { userId: "u1", matchKey: "name:sample person", categoryId: "c-money-back", isTransfer: false, appliesTo: "credit" },
    ];
    const { updates } = rekeyRows([
      row({ id: "in", direction: "credit", payeeRaw: "SAMPLE PERSON", payeeKey: "name:sample person" }),
      row({ id: "out", direction: "debit", payeeRaw: "SAMPLE PERSON", payeeKey: "name:sample person" }),
    ], rules);
    expect(updates[0]).toMatchObject({ id: "in", status: "confirmed", categoryId: "c-money-back" });
    expect(updates[1]).toEqual({ id: "out", matchKeys: ["name:sample person"] });
  });
});
