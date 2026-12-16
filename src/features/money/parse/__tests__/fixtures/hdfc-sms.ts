/**
 * HDFC Bank SMS fixtures for the money parser.
 *
 * Source: 20 screenshots of real HDFC SMS (Aug–Dec 2026), transcribed by hand.
 * The FORMAT of every body is kept exactly: line order,
 * labels, punctuation, double spaces inside names, 25-character payee
 * truncation, Indian lakh commas and the "no year" card dates.
 *
 * REDACTED, because this repo is public:
 * - account digits -> 4321, card digits -> 8765
 * - every bank reference and UPI number -> a fake 12-digit number
 * - names of people paid -> invented names of the same shape
 * - small merchants -> invented merchants of the same length
 * - the salary credit -> invented employer, amount and balance
 * - every amount -> shifted by Rs.7; receive times -> rounded to the hour
 * - subscription merchants -> "Example Cloud", "Example Media LLC"
 * Zepto is kept, because payee rules are seeded for it.
 *
 * Fixtures marked `synthetic: true` are invented to cover a rule no screenshot
 * showed. Replace each with a real SMS when one arrives.
 *
 * Amounts are integer paise. Dates are IST calendar dates (YYYY-MM-DD).
 */

export type ExpectedTxn = {
  kind: "debit" | "credit";
  channel: "upi" | "upi_mandate" | "card_upi" | "neft" | "card_refund";
  instrument: "account" | "card";
  last4: string;
  amountPaise: number;
  /** Payee with runs of whitespace collapsed to one space. Empty when the SMS names none. */
  payee: string;
  /** The bank reference or UPI RRN. Dedupe key together with `kind`. */
  ref: string;
  occurredOn: string;
  /** Only the NEFT credit format carries it. Stored only if the user opts in. */
  balancePaise?: number;
  /** A refund names the RRN and date of the payment it reverses. */
  refundOf?: { ref: string; on: string };
};

export type ExpectedParse =
  | ExpectedTxn
  | { kind: "upcoming"; amountPaise: number; payee: string; dueOn: string }
  | { kind: "ignore"; reason: "declined" | "info" | "otp" };

export type SmsFixture = {
  id: string;
  sender: string;
  /** When the phone received it, ISO 8601 in IST. Card SMS carry no year, so the parser takes it from here. */
  receivedAt: string;
  body: string;
  expect: ExpectedParse;
  synthetic?: true;
  note?: string;
};

const UPI_FOOTER = "Not You?\nCall 18002586161/SMS BLOCK UPI to 7308080808";
const CARD_FOOTER = "Not You?\nCall 18002586161/SMS BLOCK CC 8765 to 7308080808";

/** Builds a savings-account UPI debit body in HDFC's "Sent Rs." format. */
const sent = (amount: string, payee: string, date: string, ref: string): string =>
  `Sent Rs.${amount}\nFrom HDFC Bank A/C *4321\nTo ${payee}\nOn ${date}\nRef ${ref}\n${UPI_FOOTER}`;

/** Builds a credit-card-on-UPI debit body in HDFC's "Txn Rs." format. */
const cardTxn = (amount: string, vpa: string, rrn: string, ddmm: string): string =>
  `Txn Rs.${amount}\nOn HDFC Bank Card 8765\nAt ${vpa}\nby UPI ${rrn}\nOn ${ddmm}\n${CARD_FOOTER}`;

const upiDebit = (amountPaise: number, payee: string, ref: string, occurredOn: string): ExpectedTxn => ({
  kind: "debit", channel: "upi", instrument: "account", last4: "4321", amountPaise, payee, ref, occurredOn,
});

const cardDebit = (amountPaise: number, payee: string, ref: string, occurredOn: string): ExpectedTxn => ({
  kind: "debit", channel: "card_upi", instrument: "card", last4: "8765", amountPaise, payee, ref, occurredOn,
});

export const HDFC_SMS: SmsFixture[] = [
  // ---- Savings account, UPI "Sent" ----
  {
    id: "sent-001", sender: "JD-HDFCBK-T", receivedAt: "2026-09-02T09:00:00+05:30",
    body: sent("8.00", "ACME DIGITAL TECHNOLOGIES", "02/09/26", "600000000001"),
    expect: upiDebit(800, "ACME DIGITAL TECHNOLOGIES", "600000000001", "2026-09-02"),
    note: "Payee is cut at 25 characters by the bank.",
  },
  {
    id: "sent-002", sender: "JD-HDFCBK-T", receivedAt: "2026-11-08T03:00:00+05:30",
    body: sent("212.00", "RAVI SHARMA", "08/11/26", "600000000002"),
    expect: upiDebit(21200, "RAVI SHARMA", "600000000002", "2026-11-08"),
  },
  {
    id: "sent-003", sender: "JD-HDFCBK-T", receivedAt: "2026-11-09T18:00:00+05:30",
    body: sent("82.00", "MANJUNATH", "09/11/26", "600000000003"),
    expect: upiDebit(8200, "MANJUNATH", "600000000003", "2026-11-09"),
  },
  {
    id: "sent-004", sender: "JD-HDFCBK-T", receivedAt: "2026-11-12T17:00:00+05:30",
    body: sent("4507.00", "SUNRISE HOME FURNISHINGS", "12/11/26", "600000000004"),
    expect: upiDebit(450700, "SUNRISE HOME FURNISHINGS", "600000000004", "2026-11-12"),
  },
  {
    id: "sent-005", sender: "AX-HDFCBK-S", receivedAt: "2026-06-19T09:00:00+05:30",
    body: sent("90.00", "Mr R  VENKATESH", "19/06/26", "600000000005"),
    expect: upiDebit(9000, "Mr R VENKATESH", "600000000005", "2026-06-19"),
    note: "The bank puts two spaces inside some names.",
  },
  {
    id: "sent-006", sender: "AX-HDFCBK-S", receivedAt: "2026-06-19T19:00:00+05:30",
    body: sent("75.00", "Miss. Anita  Raghavan", "19/06/26", "600000000006"),
    expect: upiDebit(7500, "Miss. Anita Raghavan", "600000000006", "2026-06-19"),
  },
  {
    id: "sent-007", sender: "AX-HDFCBK-S", receivedAt: "2026-06-18T18:00:00+05:30",
    body: sent("96.00", "Ramesh Gopal", "18/06/26", "600000000007"),
    expect: upiDebit(9600, "Ramesh Gopal", "600000000007", "2026-06-18"),
  },
  {
    id: "sent-008", sender: "AX-HDFCBK-S", receivedAt: "2026-06-18T22:00:00+05:30",
    body: sent("461.00", "Zepto", "18/06/26", "600000000008"),
    expect: upiDebit(46100, "Zepto", "600000000008", "2026-06-18"),
  },
  {
    id: "sent-009", sender: "JK-HDFCBK-T", receivedAt: "2026-11-11T12:00:00+05:30",
    body: sent("807.00", "SHREE GANESH SWEETS AND T", "11/11/26", "600000000009"),
    expect: upiDebit(80700, "SHREE GANESH SWEETS AND T", "600000000009", "2026-11-11"),
  },
  {
    id: "sent-010", sender: "JK-HDFCBK-T", receivedAt: "2026-12-11T10:00:00+05:30",
    body: sent("114.00", "MISTER RAO", "11/12/26", "600000000010"),
    expect: upiDebit(11400, "MISTER RAO", "600000000010", "2026-12-11"),
  },
  {
    id: "sent-011", sender: "JX-HDFCBK-T", receivedAt: "2026-11-23T17:00:00+05:30",
    body: sent("84.00", "SUNIL DAS", "23/11/26", "600000000011"),
    expect: upiDebit(8400, "SUNIL DAS", "600000000011", "2026-11-23"),
  },
  {
    id: "sent-012", sender: "JX-HDFCBK-T", receivedAt: "2026-11-25T10:00:00+05:30",
    body: sent("3507.00", "RAJESH KUMAR SHARMA PATIL", "25/11/26", "600000000012"),
    expect: upiDebit(350700, "RAJESH KUMAR SHARMA PATIL", "600000000012", "2026-11-25"),
  },
  {
    id: "sent-013", sender: "JX-HDFCBK-T", receivedAt: "2026-11-30T17:00:00+05:30",
    body: sent("32.00", "SAMPLE STALL", "30/11/26", "600000000013"),
    expect: upiDebit(3200, "SAMPLE STALL", "600000000013", "2026-11-30"),
    note: "Same payee three times in the samples. A payee rule should only ask once.",
  },
  {
    id: "sent-014", sender: "JX-HDFCBK-T", receivedAt: "2026-12-11T17:00:00+05:30",
    body: sent("67.00", "K Suresh", "11/12/26", "600000000014"),
    expect: upiDebit(6700, "K Suresh", "600000000014", "2026-12-11"),
  },
  {
    id: "sent-015", sender: "AD-HDFCBK-T", receivedAt: "2026-12-12T20:00:00+05:30",
    body: sent("127.00", "MOHAN K", "12/12/26", "600000000015"),
    expect: upiDebit(12700, "MOHAN K", "600000000015", "2026-12-12"),
  },
  {
    id: "sent-016", sender: "AD-HDFCBK-T", receivedAt: "2026-12-12T20:00:00+05:30",
    body: sent("778.00", "BELLA PIZZERIA", "12/12/26", "600000000016"),
    expect: upiDebit(77800, "BELLA PIZZERIA", "600000000016", "2026-12-12"),
  },
  {
    id: "sent-017", sender: "AD-HDFCBK-T", receivedAt: "2026-12-15T13:00:00+05:30",
    body: sent("31.00", "SAMPLE STALL", "15/12/26", "600000000017"),
    expect: upiDebit(3100, "SAMPLE STALL", "600000000017", "2026-12-15"),
  },
  {
    id: "sent-018", sender: "AD-HDFCBK-T", receivedAt: "2026-12-15T16:00:00+05:30",
    body: sent("19.00", "SAMPLE STALL", "15/12/26", "600000000018"),
    expect: upiDebit(1900, "SAMPLE STALL", "600000000018", "2026-12-15"),
  },

  // ---- Savings account, UPI autopay ----
  {
    id: "mandate-001", sender: "VD-HDFCBK-S", receivedAt: "2026-08-01T22:00:00+05:30",
    body:
      "UPI Mandate:\nSent Rs.156.00\nfrom HDFC Bank A/c 4321\nTo Example Cloud\n01/08/26\nRef 600000000019\n" +
      "Not You? Call 18002586161/SMS BLOCK UPI to 7308080808",
    expect: {
      kind: "debit", channel: "upi_mandate", instrument: "account", last4: "4321",
      amountPaise: 15600, payee: "Example Cloud", ref: "600000000019", occurredOn: "2026-08-01",
    },
    note: "Differs from sent-*: lowercase 'from', 'A/c' with no asterisk, and a date line with no 'On'.",
  },

  // ---- Credit card on UPI ("Txn Rs.") ----
  {
    id: "card-001", sender: "BP-HDFCBK-S", receivedAt: "2026-11-13T14:00:00+05:30",
    body: cardTxn("307.14", "*test@hdfcbank", "600000000020", "13-11"),
    expect: cardDebit(30714, "*test@hdfcbank", "600000000020", "2026-11-13"),
    note: "Paise are not always .00.",
  },
  {
    id: "card-002", sender: "BP-HDFCBK-S", receivedAt: "2026-11-17T20:00:00+05:30",
    body: cardTxn("254.00", "*payu@hdfcban", "600000000021", "17-11"),
    expect: cardDebit(25400, "*payu@hdfcban", "600000000021", "2026-11-17"),
    note: "The bank masks and cuts merchant VPAs. '*payu@' is a gateway that hides the real merchant.",
  },
  {
    id: "card-003", sender: "BP-HDFCBK-S", receivedAt: "2026-11-19T18:00:00+05:30",
    body: cardTxn("184.00", "*x7p2@pty", "600000000022", "19-11"),
    expect: cardDebit(18400, "*x7p2@pty", "600000000022", "2026-11-19"),
  },
  {
    id: "card-004", sender: "VD-HDFCBK-S", receivedAt: "2026-08-23T23:00:00+05:30",
    body: cardTxn("489.00", "ZEPTOONLINE@ybl", "600000000023", "23-08"),
    expect: cardDebit(48900, "ZEPTOONLINE@ybl", "600000000023", "2026-08-23"),
  },
  {
    id: "card-005", sender: "VD-HDFCBK-S", receivedAt: "2026-08-25T23:00:00+05:30",
    body: cardTxn("638.00", "zepto.easebuzz@axisbank", "600000000024", "25-08"),
    expect: cardDebit(63800, "zepto.easebuzz@axisbank", "600000000024", "2026-08-25"),
  },
  {
    id: "card-006", sender: "JM-HDFCBK-S", receivedAt: "2026-11-30T09:00:00+05:30",
    body: cardTxn("139.00", "*ab1c@ptys", "600000000025", "30-11"),
    expect: cardDebit(13900, "*ab1c@ptys", "600000000025", "2026-11-30"),
  },
  {
    id: "card-007", sender: "JM-HDFCBK-S", receivedAt: "2026-12-02T16:00:00+05:30",
    body: cardTxn("496.00", "*esbz@hdfcbank", "600000000026", "02-12"),
    expect: cardDebit(49600, "*esbz@hdfcbank", "600000000026", "2026-12-02"),
    note: "Same amount and day as card-011 but a different RRN. Both are real debits; dedupe must keep both.",
  },
  {
    id: "card-008", sender: "JM-HDFCBK-S", receivedAt: "2026-12-04T21:00:00+05:30",
    body: cardTxn("32.00", "*1183@ybl", "600000000027", "04-12"),
    expect: cardDebit(3200, "*1183@ybl", "600000000027", "2026-12-04"),
  },
  {
    id: "card-009", sender: "JM-HDFCBK-S", receivedAt: "2026-12-06T13:00:00+05:30",
    body: cardTxn("218.00", "*LINE@ybl", "600000000028", "06-12"),
    expect: cardDebit(21800, "*LINE@ybl", "600000000028", "2026-12-06"),
  },
  {
    id: "card-010", sender: "AX-HDFCBK-S", receivedAt: "2026-11-20T22:00:00+05:30",
    body: cardTxn("123.00", "*wca3@pty", "600000000029", "20-11"),
    expect: cardDebit(12300, "*wca3@pty", "600000000029", "2026-11-20"),
  },
  {
    id: "card-011", sender: "AX-HDFCBK-S", receivedAt: "2026-12-02T16:00:00+05:30",
    body: cardTxn("496.00", "*LINE@ybl", "600000000030", "02-12"),
    expect: cardDebit(49600, "*LINE@ybl", "600000000030", "2026-12-02"),
  },
  {
    id: "card-012", sender: "JK-HDFCBK-S", receivedAt: "2026-11-12T12:00:00+05:30",
    body: cardTxn("106.00", "*1.bd@axisba", "600000000031", "12-11"),
    expect: cardDebit(10600, "*1.bd@axisba", "600000000031", "2026-11-12"),
    note: "Receive time was off-screen; noon is a placeholder. Only the date matters here.",
  },
  {
    id: "card-013", sender: "JK-HDFCBK-S", receivedAt: "2026-11-12T16:00:00+05:30",
    body: cardTxn("268.00", "*payu@mairtel", "600000000032", "12-11"),
    expect: cardDebit(26800, "*payu@mairtel", "600000000032", "2026-11-12"),
  },
  {
    id: "card-014", sender: "AD-HDFCBK-S", receivedAt: "2026-12-09T12:00:00+05:30",
    body: cardTxn("335.00", "*LINE@ybl", "600000000033", "09-12"),
    expect: cardDebit(33500, "*LINE@ybl", "600000000033", "2026-12-09"),
  },
  {
    id: "card-015", sender: "AD-HDFCBK-S", receivedAt: "2026-12-09T20:00:00+05:30",
    body: cardTxn("78.00", "*vqo9@pty", "600000000034", "09-12"),
    expect: cardDebit(7800, "*vqo9@pty", "600000000034", "2026-12-09"),
  },
  {
    id: "card-016", sender: "AD-HDFCBK-S", receivedAt: "2026-12-12T19:00:00+05:30",
    body: cardTxn("392.00", "*8285@pty", "600000000035", "12-12"),
    expect: cardDebit(39200, "*8285@pty", "600000000035", "2026-12-12"),
  },
  {
    id: "card-017", sender: "AD-HDFCBK-S", receivedAt: "2026-12-13T21:00:00+05:30",
    body: cardTxn("407.00", "*LINE@ybl", "600000000036", "13-12"),
    expect: cardDebit(40700, "*LINE@ybl", "600000000036", "2026-12-13"),
  },
  {
    id: "card-018", sender: "AD-HDFCBK-S", receivedAt: "2027-01-01T00:05:00+05:30",
    body: cardTxn("150.00", "*LINE@ybl", "600000000037", "31-12"),
    expect: cardDebit(15000, "*LINE@ybl", "600000000037", "2026-12-31"),
    synthetic: true,
    note: "Year boundary: a 31-12 card date received on 1 Jan belongs to the previous year.",
  },

  // ---- Upcoming autopay notice: NOT a transaction ----
  {
    id: "emandate-001", sender: "BP-HDFCBK-S", receivedAt: "2026-11-12T16:00:00+05:30",
    body:
      "E-Mandate!\nRs.406.00 will be deducted on\n13/11/26, 00:00:00\nFor Example Media LLC mandate\n" +
      "UMN\n0123456789abcdef0123456789abcdef\n@ybl\nMaintain Balance\n-HDFC Bank",
    expect: { kind: "upcoming", amountPaise: 40600, payee: "Example Media LLC", dueOn: "2026-11-13" },
    note: "Booking this as a debit would double-count the real debit that follows it.",
  },

  // ---- Credits ----
  {
    id: "neft-credit-001", sender: "VD-HDFCBK-S", receivedAt: "2026-11-30T18:00:00+05:30",
    body:
      "Update! INR 1,05,000.00 deposited in HDFC Bank A/c XX4321 on 30-NOV-26 for FT-A2AINT01 - 1000000001 - - " +
      "XXXXXXXXXX0000 - ACME GAMES PRIVATE LIMITED-PAYROLL.Avl bal INR 1,32,500.50. Cheque deposits in A/C are subject to clearing",
    expect: {
      kind: "credit", channel: "neft", instrument: "account", last4: "4321", amountPaise: 10500000,
      payee: "ACME GAMES PRIVATE LIMITED-PAYROLL", ref: "neft:1000000001:2026-11-30:10500000", occurredOn: "2026-11-30",
      balancePaise: 13250050,
    },
    note: "Amounts use lakh commas (1,05,000.00). Employer, amount and balance are invented. The 2nd field is not proven unique across months, so the ref also carries date and amount.",
  },
  {
    id: "card-refund-001", sender: "AX-HDFCBK-S", receivedAt: "2026-12-06T17:00:00+05:30",
    body:
      "Alert! Rs. 241 refunded by UPICC-04-12-2026-600000000038 on 05/DEC/2026 & adjusted against HDFC Bank " +
      "Credit Card 8765 View updated balance here:https://1.hdfc.bank.in/HDFCBK/s/abcd1234",
    expect: {
      kind: "credit", channel: "card_refund", instrument: "card", last4: "8765", amountPaise: 24100,
      payee: "", ref: "refund:600000000038:2026-12-05:24100", occurredOn: "2026-12-05",
      refundOf: { ref: "600000000038", on: "2026-12-04" },
    },
    note: "'Rs. 241' has a space and no paise. The SMS names the ORIGINAL payment's RRN; the ref adds date and amount so two partial refunds stay two rows.",
  },

  // ---- Not transactions ----
  {
    id: "declined-001", sender: "VD-HDFCBK-S", receivedAt: "2026-11-28T10:00:00+05:30",
    body: "UPI Transaction Declined for your HDFC Bank\naccount ending 4321 for security reasons.For\nassistance, Call 18001600/18002600",
    expect: { kind: "ignore", reason: "declined" },
  },
  {
    id: "info-001", sender: "AX-HDFCBK-S", receivedAt: "2026-11-27T19:00:00+05:30",
    body:
      "Update!\nFrom 1 Jan 2027, HDFC Bank will stop UPI SMS alerts up to Rs.500. All UPI email alerts continue. " +
      "Update email: https://1.hdfc.bank.in/HDFCBK/a/abcde",
    expect: { kind: "ignore", reason: "info" },
    note: "Mentions 'Rs.500' and 'UPI' but is not a payment.",
  },
  {
    id: "otp-001", sender: "AD-HDFCBK-T", receivedAt: "2026-12-14T11:00:00+05:30",
    body:
      "OTP is 482913 for txn of INR 1,250.00 at EXAMPLE STORE on HDFC Bank card ending 8765. " +
      "Valid till 11:05. Do not share OTP for security reasons",
    expect: { kind: "ignore", reason: "otp" },
    synthetic: true,
    note: "Invented. The parser must drop any SMS mentioning OTP, one-time or password before it reads an amount.",
  },
];

/**
 * Seen in the screenshots but only partly visible. Ask for full samples
 * before writing these parsers. Not used by tests.
 */
export const PENDING_FORMATS = [
  "UPI credit to the savings account: 'Credit Alert! Rs.<amt> credited to HDFC Bank A/c XX4321 on <dd-mm-yy> from VPA <vpa> (UPI <rrn>)' — the middle words were hidden.",
  "Credit card bill payment — not in the samples. Needed to classify it as a transfer.",
  "ATM withdrawal and debit-card swipe — not in the samples.",
];
