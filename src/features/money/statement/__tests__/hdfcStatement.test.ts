import { describe, expect, it } from "vitest";
import { parseHdfcDelimited, parseHdfcRows, statementPayee, upiRef } from "../hdfcStatement";
import { DELIMITED, EXCEL_ROWS } from "./fixtures";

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
    expect(statementPayee("UPI-SAMPLE-HYPHEN NAME-A.B@OKSBI-SBIN0000001-600000000209-UPI")).toBe("a.b@oksbi (SAMPLE-HYPHEN NAME)");
  });

  it("keeps a short narration for everything else", () => {
    expect(statementPayee("ATW-512345XXXXXX1234-S1ANSB01-SAMPLE CITY")).toBe("ATW-512345XXXXXX1234-S1ANSB01-SAMPLE CITY");
    expect(statementPayee("NEFT CR-SBIN0000001-SAMPLE EMPLOYER LTD-SALARY SEP 2026-SBINN52026091800001").length).toBeLessThanOrEqual(60);
  });
});
