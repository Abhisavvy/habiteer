/**
 * Reads HDFC savings-account statements from NetBanking: the "Delimited"
 * text download, and the Excel download once saved as .xlsx. Only the
 * transaction table is read; the account details and summary around it are
 * skipped. Zero dependencies.
 */
import { collapseWhitespace } from "../parse/normalize";

/** One statement row. Dates are IST calendar dates; amounts are integer paise. */
export type StatementLine = {
  date: string;
  narration: string;
  /** The "Chq/Ref Number" cell as printed (UPI rows pad the reference with zeros). */
  ref: string;
  direction: "debit" | "credit";
  amountPaise: number;
  balancePaise: number | null;
};

type Columns = { date: number; narration: number; ref: number; debit: number; credit: number; balance: number };

/** Finds the table columns from a header row, or null when the row is not the header. */
function columnsOf(header: string[]): Columns | null {
  const find = (re: RegExp) => header.findIndex((h) => re.test(h.trim()));
  const cols = {
    date: find(/^date$/i),
    narration: find(/narration/i),
    ref: find(/chq|ref/i),
    debit: find(/debit|withdrawal/i),
    credit: find(/credit|deposit/i),
    balance: find(/closing|balance/i),
  };
  return cols.date >= 0 && cols.narration >= 0 && cols.debit >= 0 && cols.credit >= 0 ? cols : null;
}

/** "16/09/26", "16/09/2026" or a Date → "2026-09-16"; null for anything else. */
function toIsoDate(cell: unknown): string | null {
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) return cell.toISOString().slice(0, 10);
  const m = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/.exec(String(cell ?? "").trim());
  if (!m) return null;
  const year = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${year}-${m[2]}-${m[1]}`;
}

/** "1,234.5" or 1234.5 → 123450. Built from the digits, never via float maths. Null when empty or not a number. */
function toPaise(cell: unknown): number | null {
  if (cell === null || cell === undefined) return null;
  const s = (typeof cell === "number" ? cell.toFixed(2) : String(cell)).replace(/[,\s]/g, "");
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
}

/** Turns table rows (cells as text, numbers or Dates) into statement lines. */
function linesFrom(rows: unknown[][], cols: Columns): StatementLine[] {
  const out: StatementLine[] = [];
  for (const row of rows) {
    const date = toIsoDate(row[cols.date]);
    if (!date) continue;
    const debit = toPaise(row[cols.debit]) ?? 0;
    const credit = toPaise(row[cols.credit]) ?? 0;
    if (debit === 0 && credit === 0) continue;
    out.push({
      date,
      narration: collapseWhitespace(String(row[cols.narration] ?? "")),
      ref: cols.ref >= 0 ? String(row[cols.ref] ?? "").trim() : "",
      direction: debit > 0 ? "debit" : "credit",
      amountPaise: debit > 0 ? debit : credit,
      balancePaise: cols.balance >= 0 ? toPaise(row[cols.balance]) : null,
    });
  }
  return out;
}

/**
 * Parses the "Delimited" download. Cells are comma-separated and padded with
 * spaces. A narration may itself hold a comma, so a row with extra cells has
 * them joined back into the narration.
 * @returns [] when the text has no statement header.
 */
export function parseHdfcDelimited(text: string): StatementLine[] {
  const raw = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  const headerAt = raw.findIndex((l) => columnsOf(l.split(",")) !== null);
  if (headerAt < 0) return [];
  const header = raw[headerAt].split(",");
  const cols = columnsOf(header)!;
  const width = header.length;
  const rows = raw.slice(headerAt + 1).map((l) => {
    const cells = l.split(",");
    if (cells.length <= width) return cells;
    const extra = cells.length - width;
    const narration = cells.slice(cols.narration, cols.narration + extra + 1).join(",");
    return [...cells.slice(0, cols.narration), narration, ...cells.slice(cols.narration + extra + 1)];
  });
  return linesFrom(rows, cols);
}

/**
 * Parses the Excel download, given its rows (for example from exceljs). The
 * header row is found by its column names; the preamble above it and the
 * summary below the table are skipped.
 */
export function parseHdfcRows(rows: unknown[][]): StatementLine[] {
  const headerAt = rows.findIndex((r) => columnsOf(r.map((c) => String(c ?? ""))) !== null);
  if (headerAt < 0) return [];
  const cols = columnsOf(rows[headerAt].map((c) => String(c ?? "")))!;
  return linesFrom(rows.slice(headerAt + 1), cols);
}

const UPI_NARRATION = /^UPI-/i;

/**
 * The 12-digit UPI reference of a UPI line: from the narration
 * ("UPI-NAME-ID-IFSC-<ref>-NOTE"), else from the reference cell without its
 * zero padding. Null for lines that are not UPI.
 */
export function upiRef(narration: string, refCell: string): string | null {
  if (!UPI_NARRATION.test(narration)) return null;
  const inNarration = /-(\d{12})(?:-|$)/.exec(narration);
  if (inNarration) return inNarration[1];
  const cell = refCell.trim().replace(/^0+/, "");
  return /^\d{12}$/.test(cell) ? cell : null;
}

/** Longest payee text kept for a non-UPI line. */
const MAX_PAYEE_CHARS = 60;

/**
 * The payee of a statement line, written so payee keys line up with alerts:
 * a UPI line becomes "<upi id lower-cased> (<NAME>)", like a savings email.
 * Other lines keep their narration, cut to 60 characters.
 */
export function statementPayee(narration: string): string {
  const n = collapseWhitespace(narration);
  if (UPI_NARRATION.test(n)) {
    const parts = n.split("-");
    const idAt = parts.findIndex((p, i) => i > 0 && p.includes("@"));
    if (idAt > 1) return `${parts[idAt].toLowerCase()} (${parts.slice(1, idAt).join("-")})`;
  }
  return n.slice(0, MAX_PAYEE_CHARS).trim();
}
