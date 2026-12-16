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
