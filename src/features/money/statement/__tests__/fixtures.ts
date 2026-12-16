/**
 * Synthetic HDFC savings statements. Every name, UPI ID, reference and
 * balance here is made up; the layout copies NetBanking's downloads.
 */

/** NetBanking → Account Statement → "Delimited" (.txt): fixed-width padded cells, comma-separated. */
export const DELIMITED = [
  "",
  "  Date     ,Narration                                                                                                                ,Value Dat,Debit Amount       ,Credit Amount      ,Chq/Ref Number   ,Closing Balance",
  "  16/09/26  ,UPI-SAMPLE SWEETS-PAYTMQR1EXAMPLE@PTYS-YESB0PTMUPI-600000000201-PAYMENT FROM PHONE                         ,16/09/26 ,         139.00,           0.00,0000600000000201 ,      10861.00",
  "  17/09/26  ,UPI-MR SAMPLE PERSON-SAMPLE.PERSON@OKAXIS-UTIB0000000-600000000202-SENT USING PAYTM, THANKS               ,17/09/26 ,           0.00,         500.00,0000600000000202 ,      11361.00",
  "  18/09/26  ,NEFT CR-SBIN0000001-SAMPLE EMPLOYER LTD-SALARY SEP 2026-SBINN52026091800001                              ,18/09/26 ,           0.00,       50000.00,SBINN52026091800001,      61361.00",
  "  19/09/26  ,ATW-512345XXXXXX1234-S1ANSB01-SAMPLE CITY                                                                ,19/09/26 ,        2000.00,           0.00,0000000000004567 ,      59361.00",
  "  20/09/26  ,UPI-SAMPLE PHARMA-BHARATPE.1@FBPE-FDRL0001382-600000000205-UPI                                           ,21/09/26 ,         318.50,           0.00,0000600000000205 ,      59042.50",
  "",
].join("\n");

/** The Excel download after "Save as .xlsx": a preamble with account details, the table, then a summary. */
export const EXCEL_ROWS: unknown[][] = [
  ["HDFC BANK Ltd.", null, null, null, null, null, null],
  ["Statement of accounts", null, null, null, null, null, null],
  ["Account No :", "00000000004321", null, null, null, null, null],
  [null, null, null, null, null, null, null],
  ["Date", "Narration", "Chq./Ref.No.", "Value Dt", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"],
  ["********", "********", "********", "********", "********", "********", "********"],
  ["16/09/26", "UPI-SAMPLE SWEETS-PAYTMQR1EXAMPLE@PTYS-YESB0PTMUPI-600000000201-PAYMENT FROM PHONE", "0000600000000201", "16/09/26", 139, null, 10861],
  [new Date(Date.UTC(2026, 8, 20)), "UPI-SAMPLE PHARMA-BHARATPE.1@FBPE-FDRL0001382-600000000205-UPI", "0000600000000205", "21/09/26", "318.50", null, "59,042.50"],
  ["********", "********", "********", "********", "********", "********", "********"],
  ["STATEMENT SUMMARY :-", null, null, null, null, null, null],
  ["Opening Balance", "Dr Count", "Cr Count", "Debits", "Credits", "Closing Bal", null],
];

/**
 * NetBanking's plain-text statement ("Text" download): fixed-width columns
 * (date 8, narration 40, ref 16, value date 8, withdrawal 18, deposit 18,
 * balance 18, two spaces between), narrations wrapped in 40-character slices,
 * page headers repeated mid-row, and a summary at the end. Built here so the
 * columns line up exactly like the real file.
 */
const SEP = "--------  ----------------------------------------  ----------------  --------  ------------------  ------------------  ------------------";
const PAGE_HEAD = (page: number) => [
  "",
  `HDFC BANK Ltd.                                     Page No .:   ${page}                                        Statement of accounts`,
  "",
  "MR      SAMPLE PERSON",
  "                                                                         Account No     : 00000000004321   OTHER",
  "Statement From      : 01/09/2026  To: 30/11/2026",
  "",
  SEP,
  "Date      Narration\t\t\t\t    Chq./Ref.No.      Value Dt  Withdrawal Amt.        Deposit Amt.     Closing Balance",
  SEP,
  "",
];
const amt = (v: string) => v.padStart(18);
/** One statement row as printed: the first narration slice on the date line, the rest below it. */
function textRow(date: string, narration: string, ref: string, wd: string, dep: string, bal: string): string[] {
  const slices = narration.match(/.{1,40}/g) ?? [""];
  const first = `${date}  ${slices[0].padEnd(40)}  ${ref.padEnd(16)}  ${date}  ${amt(wd)}  ${amt(dep)}  ${amt(bal)}   `;
  return [first, ...slices.slice(1).map((x) => `          ${x.padEnd(40)}`.padEnd(138))];
}
const rows = [
  textRow("16/09/26", "UPI-SAMPLE SWEETS-PAYTMQR1EXAMPLE@PTYS-YESB0PTMUPI-600000000201-NO REMARK", "0000600000000201", "139.00", "", "110,861.00"),
  textRow("17/09/26", "UPI-SAMPLE PERSON B-9800000000-2@AXL-SBIN0000001-600000000202-PAID VIA CRED", "0000600000000202", "32,000.00", "", "78,861.00"),
  textRow("17/09/26", "UPI-NPCI BHIM-BHIMCASHBACK@HDFCBANK-HDFC0000001-600000000203-BHIMCASHBACK", "0000600000000203", "", "2.00", "78,863.00"),
  textRow("18/09/26", "UPI-SAMPLE SHOP-******7731@YBL-YESB0YBLUPI-600000000204-NO REMARK", "0000600000000204", "24.00", "", "78,839.00"),
  textRow("19/09/26", "ACH D- INDIAN CLEARING CORP-0000SAMPLE01", "0000003285414203", "40,000.00", "", "38,839.00"),
  textRow("20/09/26", "REV-UPI-00000000004321-******0802@UPI-600000000204-NO REMARK", "0000600000000204", "", "24.00", "38,863.00"),
  textRow("30/09/26", "FT-A2AINT01 - 1234567890 -  - 50200000001111 - SAMPLE EMPLOYER PRIVATE LIMITED-PAYROLL", "0000011234567890", "", "100,000.00", "138,863.00"),
];
// A page break lands inside the first row's narration, as in the real file.
export const HDFC_TEXT = [
  ...PAGE_HEAD(1),
  rows[0][0],
  "                                                 **Continue** ",
  ...PAGE_HEAD(2),
  ...rows[0].slice(1),
  ...rows.slice(1).flat(),
  "",
  "********  ****************************************  ****************  ********  ******************  ******************  ******************",
  "",
  "         STATEMENT SUMMARY  :- ",
  "           Opening Balance                                                      Debits              Credits          Closing Bal ",
  "                111,000.00                                                   72,163.00           100,026.00          138,863.00 ",
  "",
  "                                                                              Dr Count             Cr Count ",
  "                                                                                   4                   3 ",
  "",
  "                                            ---  End Of Statement ---  ",
].join("\n");
