import { describe, expect, it } from "vitest";
import { parseHdfcDelimited, parseHdfcRows, parseHdfcText, parseStatement, statementPayee, statementSummary, upiRef } from "../hdfcStatement";
import { DELIMITED, EXCEL_ROWS, HDFC_TEXT } from "./fixtures";

describe("parseHdfcDelimited — the NetBanking 'Delimited' download", () => {
  const lines = parseHdfcDelimited(DELIMITED);

  it("reads every transaction line, with IST dates and integer paise", () => {
    expect(lines).toHaveLength(5);
    expect(lines[0]).toMatchObject({ date: "2026-09-16", direction: "debit", amountPaise: 13900, balancePaise: 1086100 });
    expect(lines[2]).toMatchObject({ date: "2026-09-18", direction: "credit", amountPaise: 5000000 });
    expect(lines[4]).toMatchObject({ date: "2026-09-20", amountPaise: 31850 });
  });

  it("keeps a narration that contains a comma in one piece", () => {
    expect(lines[1].narration).toBe("UPI-MR SAMPLE PERSON-SAMPLE.PERSON@OKAXIS-UTIB0000000-600000000202-SENT USING PAYTM, THANKS");
    expect(lines[1]).toMatchObject({ direction: "credit", amountPaise: 50000 });
  });

  it("returns nothing for a file with no statement header", () => {
    expect(parseHdfcDelimited("hello\nworld")).toEqual([]);
  });
});

describe("parseHdfcRows — the Excel download", () => {
  it("finds the table under the preamble, skips the star rows and the summary", () => {
    const lines = parseHdfcRows(EXCEL_ROWS);
    expect(lines.map((l) => [l.date, l.direction, l.amountPaise])).toEqual([
      ["2026-09-16", "debit", 13900],
      ["2026-09-20", "debit", 31850],
    ]);
    expect(lines[1].balancePaise).toBe(5904250);
  });
});

describe("upiRef and statementPayee — what a narration says", () => {
  it("takes the 12-digit UPI reference from a UPI narration", () => {
    expect(upiRef("UPI-SAMPLE SWEETS-PAYTMQR1EXAMPLE@PTYS-YESB0PTMUPI-600000000201-PAYMENT FROM PHONE", "0000600000000201")).toBe("600000000201");
  });

  it("falls back to the reference column for UPI, and gives none for other lines", () => {
    expect(upiRef("UPI-X-Y@YBL-NOREF", "0000600000000999")).toBe("600000000999");
    expect(upiRef("ATW-512345XXXXXX1234-S1ANSB01-SAMPLE CITY", "0000000000004567")).toBeNull();
  });

  it("writes a UPI payee the way savings emails do: ID, then the name in brackets", () => {
    expect(statementPayee("UPI-SAMPLE SWEETS-PAYTMQR1EXAMPLE@PTYS-YESB0PTMUPI-600000000201-PAYMENT FROM PHONE"))
      .toBe("paytmqr1example@ptys (SAMPLE SWEETS)");
    // Real UPI IDs often hold a hyphen ("9800000000-2@axl"); payee names don't.
    expect(statementPayee("UPI-SAMPLE PERSON B-9800000000-2@AXL-SBIN0000001-600000000202-PAID VIA CRED")).toBe("9800000000-2@axl (SAMPLE PERSON B)");
    expect(statementPayee("UPI-SAMPLE SHOP-******7731@YBL-YESB0YBLUPI-600000000204-NO REMARK")).toBe("******7731@ybl (SAMPLE SHOP)");
  });

  it("keeps a short narration for everything else", () => {
    expect(statementPayee("ATW-512345XXXXXX1234-S1ANSB01-SAMPLE CITY")).toBe("ATW-512345XXXXXX1234-S1ANSB01-SAMPLE CITY");
    expect(statementPayee("NEFT CR-SBIN0000001-SAMPLE EMPLOYER LTD-SALARY SEP 2026-SBINN52026091800001").length).toBeLessThanOrEqual(60);
  });

  it("never keeps a long account number in a payee", () => {
    expect(statementPayee("REV-UPI-00000000004321-******0802@UPI-600000000204-NO REMARK")).toBe("REV-UPI-*4321-******0802@UPI-*0204-NO REMARK");
    expect(statementPayee("FT-A2AINT01 - 1234567890 -  - 50200000001111 - SAMPLE EMPLOYER")).toBe("FT-A2AINT01 - *7890 - - *1111 - SAMPLE EMPLOYER");
  });

  it("reads a reversal's UPI reference", () => {
    expect(upiRef("REV-UPI-00000000004321-******0802@UPI-600000000204-NO REMARK", "0000600000000204")).toBe("600000000204");
  });
});

describe("parseHdfcText — the plain-text statement", () => {
  const lines = parseHdfcText(HDFC_TEXT);

  it("reads every row, joining narrations across wrapped lines and page breaks", () => {
    expect(lines).toHaveLength(7);
    expect(lines[0]).toMatchObject({
      date: "2026-09-16", direction: "debit", amountPaise: 13900, balancePaise: 11086100,
      narration: "UPI-SAMPLE SWEETS-PAYTMQR1EXAMPLE@PTYS-YESB0PTMUPI-600000000201-NO REMARK",
    });
    expect(lines[1]).toMatchObject({ direction: "debit", amountPaise: 3200000, balancePaise: 7886100 });
    expect(lines[2]).toMatchObject({ direction: "credit", amountPaise: 200 });
    expect(lines[6]).toMatchObject({ direction: "credit", amountPaise: 10000000, ref: "0000011234567890" });
  });

  it("adds up to the statement's own summary", () => {
    expect(statementSummary(HDFC_TEXT)).toEqual({ debitPaise: 7216300, creditPaise: 10002600, debitCount: 4, creditCount: 3 });
    const sum = (d: string) => lines.filter((l) => l.direction === d).reduce((s, l) => s + l.amountPaise, 0);
    expect(sum("debit")).toBe(7216300);
    expect(sum("credit")).toBe(10002600);
  });
});

describe("parseStatement — picks the reader by the file's layout", () => {
  it("reads both text layouts", () => {
    expect(parseStatement(HDFC_TEXT)).toHaveLength(7);
    expect(parseStatement(DELIMITED)).toHaveLength(5);
    expect(statementSummary(DELIMITED)).toBeNull();
  });
});
