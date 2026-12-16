import { describe, it, expect } from "vitest";
import { pickRule, type PayeeRule } from "../rules";

const rule = (matchKey: string, categoryId: string | null, appliesTo: PayeeRule["appliesTo"] = "any", isTransfer = false): PayeeRule => ({
  matchKey, categoryId, isTransfer, appliesTo,
});
const KEYS = ["vpa:acme@hdfc", "mask:5:acme@hdfc", "name:acme"]; // most specific first

describe("pickRule — which rule files a payment", () => {
  it("returns null when no rule matches a key", () => {
    expect(pickRule([rule("name:other", "c1")], KEYS, "debit")).toBeNull();
    expect(pickRule([], KEYS, "credit")).toBeNull();
  });

  it("takes the most specific key's rule", () => {
    const rules = [rule("name:acme", "c-name"), rule("vpa:acme@hdfc", "c-exact")];
    expect(pickRule(rules, KEYS, "debit")).toEqual({ categoryId: "c-exact", isTransfer: false });
  });

  it("never files a debit by a credit rule", () => {
    expect(pickRule([rule("vpa:acme@hdfc", "c-salary", "credit")], KEYS, "debit")).toBeNull();
    const rules = [rule("vpa:acme@hdfc", "c-salary", "credit"), rule("name:acme", "c-food")];
    expect(pickRule(rules, KEYS, "debit")).toEqual({ categoryId: "c-food", isTransfer: false });
  });

  it("files a credit by a credit rule before any 'any' rule, even on a less specific key", () => {
    const rules = [rule("vpa:acme@hdfc", "c-food"), rule("name:acme", "c-salary", "credit")];
    expect(pickRule(rules, KEYS, "credit")).toEqual({ categoryId: "c-salary", isTransfer: false });
  });

  it("falls back to 'any' rules for a credit, so refunds and transfers still file", () => {
    expect(pickRule([rule("name:acme", "c-food")], KEYS, "credit")).toEqual({ categoryId: "c-food", isTransfer: false });
    expect(pickRule([rule("name:acme", null, "any", true)], KEYS, "credit")).toEqual({ categoryId: null, isTransfer: true });
  });

  it("keeps key order within the credit scope", () => {
    const rules = [rule("name:acme", "c-name", "credit"), rule("mask:5:acme@hdfc", "c-mask", "credit")];
    expect(pickRule(rules, KEYS, "credit")).toEqual({ categoryId: "c-mask", isTransfer: false });
  });
});
