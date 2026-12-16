import { describe, it, expect } from "vitest";
import {
  formatRupees, payeeLabel, topCategories, monthSummary, rulesFiledSince, sortByPayee, filesWith, categoriesFor, sortChoices,
  type Txn, type Category,
} from "../derived";

describe("formatRupees with whole: true — dashboard totals", () => {
  it("rounds to whole rupees, half up, keeping Indian grouping and the sign", () => {
    expect(formatRupees(7842069, { whole: true })).toBe("₹78,421");
    expect(formatRupees(43649, { whole: true })).toBe("₹436");
    expect(formatRupees(43650, { whole: true })).toBe("₹437");
    expect(formatRupees(-43650, { whole: true })).toBe("-₹437");
    expect(formatRupees(10500000, { whole: true })).toBe("₹1,05,000");
  });
});

describe("formatRupees", () => {
  it("groups in lakhs and crores and drops zero paise", () => {
    expect(formatRupees(13900)).toBe("₹139");
    expect(formatRupees(43695)).toBe("₹436.95");
    expect(formatRupees(10500000)).toBe("₹1,05,000");
    expect(formatRupees(123456789)).toBe("₹12,34,567.89");
    expect(formatRupees(0)).toBe("₹0");
  });
});

describe("payeeLabel", () => {
  it("shows the holder's name first when the email gave one", () => {
    expect(payeeLabel("paytmqr1example@ptys (Sample Sweets)")).toEqual({ name: "Sample Sweets", detail: "paytmqr1example@ptys" });
  });
  it("shortens a masked UPI ID to its visible tail", () => {
    expect(payeeLabel("*********ab1c@ptys")).toEqual({ name: "…ab1c@ptys", detail: "card UPI, name hidden by the bank" });
  });
  it("keeps plain names and account transfers as they are", () => {
    expect(payeeLabel("ZEPTO MARKETPLACE PRIVATE")).toEqual({ name: "ZEPTO MARKETPLACE PRIVATE", detail: "" });
    expect(payeeLabel("account *9876")).toEqual({ name: "account *9876", detail: "" });
    expect(payeeLabel("")).toEqual({ name: "Unknown payee", detail: "" });
  });
});

const cat = (id: string, name: string, kind: Category["kind"] = "expense"): Category => ({ id, name, color: "#808080", kind });
const txn = (over: Partial<Txn>): Txn => ({
  id: Math.random().toString(36), direction: "debit", amountPaise: 10000, occurredOn: "2026-12-10", payeeRaw: "x", payeeKey: "x",
  status: "confirmed", categoryId: null, filedBy: null, filedAt: null, createdAt: "2026-12-10T10:00:00Z", source: "email", ...over,
});

describe("topCategories", () => {
  const cats = [cat("a", "Bills"), cat("b", "Food"), cat("c", "Fun"), cat("d", "Rent", "fixed"), cat("e", "Travel"), cat("t", "Card bill", "transfer")];
  it("puts the most-used first and fills up by name, never offering a transfer category", () => {
    const txns = [txn({ categoryId: "c" }), txn({ categoryId: "c" }), txn({ categoryId: "b" })];
    expect(topCategories(cats, txns, 4).map((c) => c.name)).toEqual(["Fun", "Food", "Bills", "Rent"]);
  });
});

describe("monthSummary", () => {
  const cats = [cat("f", "Food"), cat("r", "Rent", "fixed"), cat("s", "SIP", "saving")];
  const budgets = [{ categoryId: "f", amountPaise: 1000000 }, { categoryId: "r", amountPaise: 2000000 }];
  it("sums this month's sorted spending per category, against its budget", () => {
    const txns = [
      txn({ categoryId: "f", amountPaise: 30000, occurredOn: "2026-12-02" }),
      txn({ categoryId: "f", amountPaise: 20000, occurredOn: "2026-12-14" }),
      txn({ categoryId: "f", amountPaise: 99900, occurredOn: "2026-11-30" }),
      txn({ categoryId: "r", amountPaise: 2000000, occurredOn: "2026-12-01" }),
      txn({ categoryId: "s", amountPaise: 500000, occurredOn: "2026-12-05" }),
      txn({ categoryId: "f", amountPaise: 5000, direction: "credit", occurredOn: "2026-12-06" }),
      txn({ categoryId: null, amountPaise: 77700, status: "transfer", occurredOn: "2026-12-07" }),
      txn({ categoryId: null, amountPaise: 11100, status: "inbox", occurredOn: "2026-12-08" }),
    ];
    const s = monthSummary(txns, cats, budgets, "2026-12-01");
    expect(s.rows).toEqual([
      { categoryId: "r", name: "Rent", spentPaise: 2000000, budgetPaise: 2000000 },
      { categoryId: "f", name: "Food", spentPaise: 45000, budgetPaise: 1000000 },
    ]);
    expect(s.totalPaise).toBe(2045000);
    expect(s.unsortedPaise).toBe(11100);
  });
});

describe("rulesFiledSince", () => {
  it("counts payments a rule filed, at ingest or from the sort screen, since a date", () => {
    const txns = [
      txn({ filedBy: "rule", filedAt: "2026-12-15T10:00:00Z" }),
      txn({ filedBy: "hand", filedAt: "2026-12-15T10:00:00Z" }),
      txn({ filedBy: null, status: "confirmed", categoryId: "f", source: "sms", createdAt: "2026-12-16T01:00:00Z" }),
      txn({ filedBy: null, status: "confirmed", categoryId: "f", source: "sheet", createdAt: "2026-12-16T01:00:00Z" }),
      txn({ filedBy: "rule", filedAt: "2026-12-01T10:00:00Z" }),
      txn({ filedBy: null, status: "inbox", source: "email", createdAt: "2026-12-16T01:00:00Z" }),
    ];
    expect(rulesFiledSince(txns, "2026-12-14")).toBe(2);
  });
});

describe("payeeLabel — masked UPI ID with a name", () => {
  it("shows the name first and the masked ID as detail", () => {
    expect(payeeLabel("******7731@ybl (SAMPLE SHOP)")).toEqual({ name: "SAMPLE SHOP", detail: "******7731@ybl" });
  });
});

describe("sortByPayee — the sort screen shows the payee with the most payments first", () => {
  type K = { id: string; occurredOn: string; payeeKey: string; matchKeys?: string[] };
  const k = (id: string, occurredOn: string, matchKeys: string[]): K => ({ id, occurredOn, payeeKey: matchKeys[0] ?? "", matchKeys });

  it("groups payments that share any key, through other payments, and puts the biggest group first", () => {
    const rows = [
      k("solo", "2026-12-15", ["vpa:solo@ybl"]),
      k("card", "2026-12-01", ["mask:6:1x2y@fbpe"]),
      k("acct", "2026-11-20", ["vpa:pharma1x2y@fbpe", "mask:6:1x2y@fbpe", "name:sample pharma"]),
      k("qr2", "2026-11-02", ["vpa:pharma.2@okaxis", "name:sample pharma"]),
    ];
    expect(sortByPayee(rows).map((r) => r.id)).toEqual(["acct", "card", "qr2", "solo"]);
  });

  it("leads each group with the payment that files the most in one tap, then the newest", () => {
    const rows = [
      k("old-wide", "2026-10-01", ["vpa:a@ybl", "name:shop a"]),
      k("new-narrow", "2026-12-01", ["vpa:a2@ybl", "name:shop a"]),
      k("newest", "2026-12-05", ["vpa:a@ybl"]),
    ];
    // old-wide shares a key with both others; each of the others shares with one.
    expect(sortByPayee(rows).map((r) => r.id)).toEqual(["old-wide", "newest", "new-narrow"]);
  });

  it("breaks a tie between groups by the newest payment in each", () => {
    const rows = [
      k("b1", "2026-11-01", ["vpa:b@ybl"]), k("b2", "2026-11-02", ["vpa:b@ybl"]),
      k("c1", "2026-12-01", ["vpa:c@ybl"]), k("c2", "2026-10-01", ["vpa:c@ybl"]),
    ];
    expect(sortByPayee(rows).map((r) => r.id)).toEqual(["c1", "c2", "b2", "b1"]);
  });

  it("uses the payee key when a payment has no identity keys, and keeps keyless payments apart", () => {
    const rows = [
      { id: "x1", occurredOn: "2026-12-01", payeeKey: "vpa:x@ybl" },
      { id: "x2", occurredOn: "2026-12-02", payeeKey: "vpa:x@ybl", matchKeys: [] },
      { id: "e1", occurredOn: "2026-12-03", payeeKey: "" },
      { id: "e2", occurredOn: "2026-12-04", payeeKey: "" },
    ];
    expect(sortByPayee(rows).map((r) => r.id)).toEqual(["x2", "x1", "e2", "e1"]);
  });
});

describe("filesWith — what 'Always file here' files in one tap", () => {
  it("counts the payments sharing a key with this one, itself included", () => {
    const rows = [
      { id: "a", occurredOn: "2026-12-01", payeeKey: "vpa:a@ybl", matchKeys: ["vpa:a@ybl", "name:shop a"] },
      { id: "b", occurredOn: "2026-12-02", payeeKey: "vpa:a2@ybl", matchKeys: ["vpa:a2@ybl", "name:shop a"] },
      { id: "c", occurredOn: "2026-12-03", payeeKey: "vpa:a2@ybl", matchKeys: ["vpa:a2@ybl"] },
      { id: "e", occurredOn: "2026-12-03", payeeKey: "" },
    ];
    expect(filesWith(rows[0], rows)).toBe(2); // c shares only with b, so one tap on a files a and b
    expect(filesWith(rows[1], rows)).toBe(3);
    expect(filesWith(rows[3], rows)).toBe(1);
  });

  it("counts only money coming in for a credit, since its rule only files credits", () => {
    const k = { payeeKey: "name:friend", matchKeys: ["name:friend"] };
    const rows = [
      { id: "in1", occurredOn: "2026-12-01", direction: "credit" as const, ...k },
      { id: "in2", occurredOn: "2026-12-02", direction: "credit" as const, ...k },
      { id: "out", occurredOn: "2026-12-03", direction: "debit" as const, ...k },
    ];
    expect(filesWith(rows[0], rows)).toBe(2);
    expect(filesWith(rows[2], rows)).toBe(3); // a debit's rule also files the payee's refunds
  });
});

describe("categoriesFor — the categories a payment can be filed into", () => {
  const cats = [cat("f", "Food"), cat("s", "SIP", "saving"), cat("sal", "Salary", "income"), cat("t", "Card bill", "transfer")];
  it("never offers income for money going out", () => {
    expect(categoriesFor("debit", cats).map((c) => c.id)).toEqual(["f", "s"]);
  });
  it("puts income first for money coming in, and keeps spending for refunds", () => {
    expect(categoriesFor("credit", cats).map((c) => c.id)).toEqual(["sal", "f", "s"]);
  });
});

describe("sortChoices — the sort card's buttons", () => {
  const cats = [
    cat("f", "Food"), cat("g", "Groceries"), cat("sal", "Salary", "income"), cat("mb", "money back", "income"), cat("t", "Card bill", "transfer"),
  ];
  const recent = [txn({ categoryId: "g" }), txn({ categoryId: "g" }), txn({ direction: "credit", categoryId: "mb" })];

  it("offers spending for a debit, most used first, with no income and no suggestions", () => {
    const c = sortChoices("debit", cats, recent, 4);
    expect(c.top.map((x) => x.id)).toEqual(["g", "f"]);
    expect(c.rest).toEqual([]);
    expect(c.suggestions).toEqual([]);
  });

  it("offers income as the big buttons for a credit, spending as refunds under More", () => {
    const c = sortChoices("credit", cats, recent, 4);
    expect(c.top.map((x) => x.id)).toEqual(["mb", "sal"]);
    expect(c.rest.map((x) => x.id)).toEqual(["g", "f"]);
  });

  it("suggests the income categories you don't have yet, matching names case-insensitively", () => {
    expect(sortChoices("credit", cats, recent, 4).suggestions).toEqual(["Interest", "Cashback"]);
    expect(sortChoices("credit", [], [], 4).suggestions).toEqual(["Salary", "Interest", "Cashback", "Money back"]);
  });

  it("caps the big buttons at n and moves the other income categories to More first", () => {
    const many = [cat("a", "A", "income"), cat("b", "B", "income"), cat("c", "C", "income"), cat("f", "Food")];
    const c = sortChoices("credit", many, [], 2);
    expect(c.top.map((x) => x.id)).toEqual(["a", "b"]);
    expect(c.rest.map((x) => x.id)).toEqual(["c", "f"]);
  });
});
