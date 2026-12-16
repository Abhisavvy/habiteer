import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_OPTIONS, parseMap, planImport, readWorkbook, summarize, type SheetData } from "../import-sheet";

/** Synthetic rows only. The real workbook never enters the repo. */
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const BASE: SheetData = {
  categories: [
    { name: "Groceries", color: "#34A853" },
    { name: "Credit Card", color: "#ffffff" },
    { name: "SIP", color: "#ff0000" },
  ],
  budgets: [
    { name: "Groceries ", amount: 15000, type: "variable", category: "Groceries" },
    { name: "Card bill", amount: 50000, type: "fixed", category: "Credit Card" },
    { name: "", amount: null, type: "", category: "" },
  ],
  expenses: [
    { date: d("2026-06-01"), category: "Groceries", description: "Veg", amount: 120.5, paidBy: "Alex" },
    { date: d("2026-06-01"), category: "Groceries", description: "Veg", amount: 120.5, paidBy: "Alex" },
    { date: d("2026-06-02"), category: "Credit Card", description: "Card bill", amount: 30000, paidBy: "Alex" },
    { date: d("2026-06-03"), category: "Dining", description: "Dinner", amount: 900, paidBy: "Sam" },
  ],
};

describe("planImport", () => {
  const plan = planImport(BASE);

  it("keeps rows on or after --until out, so they cannot double-count against bank alerts", () => {
    const cut = planImport(BASE, { ...DEFAULT_OPTIONS, until: "2026-06-02" });
    expect(cut.transactions.map((t) => t.occurredOn)).toEqual(["2026-06-01", "2026-06-01"]);
    expect(cut.skipped.filter((x) => x.reason.startsWith("on or after"))).toHaveLength(2);
  });

  it("keeps only the payers named in --map, and says how many rows each other payer had", () => {
    const only = planImport(BASE, { ...DEFAULT_OPTIONS, payers: ["Alex"] });
    expect(only.transactions.every((t) => t.paidByLabel === "Alex")).toBe(true);
    expect(only.skipped).toContainEqual({ sheet: "Expenses", row: 5, reason: 'payer "Sam" not in --map' });
  });

  it("matches payer names case-insensitively", () => {
    const only = planImport(BASE, { ...DEFAULT_OPTIONS, payers: ["sam"] });
    expect(only.transactions.map((t) => t.paidByLabel)).toEqual(["Sam"]);
  });

  it("maps expense rows to paise, dates, notes and payer labels", () => {
    expect(plan.transactions[0]).toMatchObject({
      occurredOn: "2026-06-01", categoryName: "Groceries", amountPaise: 12050, note: "Veg", paidByLabel: "Alex", status: "confirmed",
    });
    expect(plan.transactions[3]).toMatchObject({ categoryName: "Dining", paidByLabel: "Sam" });
  });

  it("gives two identical rows distinct refs, and the same refs on every run", () => {
    const [a, b] = plan.transactions;
    expect(a.ref).not.toBe(b.ref);
    expect(a.ref).toMatch(/^sheet:[0-9a-f]{24}$/);
    expect(planImport(BASE).transactions.map((t) => t.ref)).toEqual(plan.transactions.map((t) => t.ref));
  });

  it("books card-bill rows as transfers, so card spending is not counted twice", () => {
    expect(plan.transactions[2].status).toBe("transfer");
    expect(plan.categories.find((c) => c.name === "Credit Card")?.kind).toBe("transfer");
    expect(plan.categories.find((c) => c.name === "SIP")?.kind).toBe("saving");
  });

  it("adds a category used by a row but missing from the Categories tab", () => {
    expect(plan.categories.find((c) => c.name === "Dining")).toEqual({ name: "Dining", color: "#808080", kind: "expense" });
  });

  it("trims budget names and ignores blank rows", () => {
    expect(plan.budgets).toEqual([
      { name: "Groceries", categoryName: "Groceries", amountPaise: 1500000, kind: "variable" },
      { name: "Card bill", categoryName: "Credit Card", amountPaise: 5000000, kind: "fixed" },
    ]);
  });

  it("skips bad rows with a reason instead of guessing", () => {
    const bad = planImport({
      categories: [],
      budgets: [{ name: "X", amount: 100, type: "weekly", category: "Groceries" }],
      expenses: [
        { date: null, category: "Groceries", description: "", amount: 10, paidBy: "" },
        { date: d("2026-06-01"), category: "", description: "", amount: 10, paidBy: "" },
        { date: d("2026-06-01"), category: "Groceries", description: "", amount: 0, paidBy: "" },
      ],
    });
    expect(bad.transactions).toEqual([]);
    expect(bad.skipped.map((s) => `${s.sheet}:${s.row}:${s.reason}`)).toEqual([
      'Budgets:2:unknown type "weekly"',
      "Expenses:2:missing or invalid date",
      "Expenses:3:missing category",
      "Expenses:4:amount is not positive",
    ]);
  });

  it("summarises totals without listing individual rows", () => {
    const text = summarize(plan);
    expect(text).toContain("Transactions: 4");
    expect(text).toContain("(transfer, not spending)");
    expect(text).not.toContain("Veg");
  });
});

describe("parseMap", () => {
  it("reads Name=email pairs", () => {
    expect(parseMap("Alex=a@example.com, Sam = s@example.com")).toEqual(
      new Map([["alex", "a@example.com"], ["sam", "s@example.com"]]),
    );
  });
  it("rejects a malformed pair", () => {
    expect(() => parseMap("Alex")).toThrow(/Name=email/);
  });
});

describe("readWorkbook", () => {
  it("reads the three tabs the old tracker wrote, including formula results", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const e = wb.addWorksheet("Expenses");
    e.addRow(["Date", "Category", "Description", "Amount", "Paid By"]);
    e.addRow([d("2026-06-01"), "Groceries", "Veg", 120.5, "Alex"]);
    e.addRow([d("2026-06-02"), "Dining", "Dinner", { formula: "400+500", result: 900 }, "Sam"]);
    const b = wb.addWorksheet("Budgets");
    b.addRow(["Budget Name", "Amount", "Type", "Category"]);
    b.addRow(["Groceries", 15000, "variable", "Groceries"]);
    const c = wb.addWorksheet("Categories");
    c.addRow([null, null]);
    c.addRow(["Groceries", "#34A853"]);
    const path = join(mkdtempSync(join(tmpdir(), "habiteer-")), "book.xlsx");
    await wb.xlsx.writeFile(path);

    const data = await readWorkbook(path);
    expect(data.expenses).toEqual([
      { date: d("2026-06-01"), category: "Groceries", description: "Veg", amount: 120.5, paidBy: "Alex" },
      { date: d("2026-06-02"), category: "Dining", description: "Dinner", amount: 900, paidBy: "Sam" },
    ]);
    expect(data.budgets).toEqual([{ name: "Groceries", amount: 15000, type: "variable", category: "Groceries" }]);
    expect(data.categories).toEqual([{ name: "Groceries", color: "#34A853" }]);
  });
});
