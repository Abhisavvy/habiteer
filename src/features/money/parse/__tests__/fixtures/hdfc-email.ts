/**
 * HDFC Bank alert-email fixtures for the money parser.
 *
 * Source: 3 screenshots of real HDFC alert emails (RuPay credit card on UPI,
 * Nov–Dec 2026), transcribed by hand. Only the part of each email visible in
 * the screenshots is kept; the real plain-text body continues past
 * "What You Can Do if This Was Not You:", and the parser ignores that tail.
 *
 * Why email matters: from 1 Jan 2027 HDFC sends no SMS for UPI payments of
 * Rs.500 or less. Email continues for every amount, so email is the primary
 * source and SMS is the instant path for bigger payments.
 *
 * What the email adds over the SMS:
 * - The date carries the year (dd-mm-yy).
 * - The masked payee keeps ONE asterisk per hidden character, so the length of
 *   the merchant's UPI ID survives. The SMS collapses the mask to one "*".
 *
 * REDACTED, because this repo is public: card digits -> 8765, the four visible
 * VPA characters -> invented digits, references -> fake 12-digit numbers,
 * amounts -> shifted by Rs.7.
 * Asterisk counts and VPA domains are kept exactly, because they are format.
 *
 * Receive times were not visible; noon IST on the transaction date is a
 * placeholder. Only the date matters for these.
 */

import type { ExpectedParse } from "./hdfc-sms";

export type EmailFixture = {
  id: string;
  /** Display name only. The real address is confirmed when the Gmail script is set up. */
  fromName: string;
  receivedAt: string;
  body: string;
  expect: ExpectedParse;
  note?: string;
};

/** Builds the plain-text body of HDFC's RuPay-credit-card UPI alert email. */
const cardEmail = (amount: string, paidTo: string, date: string, ref: string): string =>
  [
    "Dear Customer,",
    "",
    "Greetings from HDFC Bank!",
    "",
    "We're sharing this alert to help you quickly check a recent UPI transaction made using your RuPay Credit Card.",
    "",
    "Transaction Details:",
    `Rs.${amount} has been debited from your RuPay Credit Card (ending 8765)`,
    `Paid to ${paidTo}`,
    `Date: ${date}`,
    `UPI Transaction Reference Number: ${ref}`,
    "",
    "Important Note:",
    "",
    "If you made this transaction, no action is needed.",
    "If you did not make this transaction, please act immediately. Your safety and trust are very important to us, and we are here to support you at every step.",
    "",
    "What You Can Do if This Was Not You:",
  ].join("\n");

export const HDFC_EMAIL: EmailFixture[] = [
  {
    id: "email-card-001", fromName: "HDFC Bank InstaAlerts", receivedAt: "2026-12-12T12:00:00+05:30",
    body: cardEmail("107.00", "********************5501@unitype", "12-12-26", "600000000101"),
    expect: {
      kind: "debit", channel: "card_upi", instrument: "card", last4: "8765", amountPaise: 10700,
      payee: "********************5501@unitype", ref: "600000000101", occurredOn: "2026-12-12",
    },
    note: "20 asterisks: the hidden part of the ID is 20 characters long.",
  },
  {
    id: "email-card-002", fromName: "HDFC Bank InstaAlerts", receivedAt: "2026-11-29T12:00:00+05:30",
    body: cardEmail("92.00", "******7731@ybl", "29-11-26", "600000000102"),
    expect: {
      kind: "debit", channel: "card_upi", instrument: "card", last4: "8765", amountPaise: 9200,
      payee: "******7731@ybl", ref: "600000000102", occurredOn: "2026-11-29",
    },
  },
  {
    id: "email-card-003", fromName: "HDFC Bank InstaAlerts", receivedAt: "2026-11-29T12:00:00+05:30",
    body: cardEmail("107.00", "**********4410@cnrb", "29-11-26", "600000000103"),
    expect: {
      kind: "debit", channel: "card_upi", instrument: "card", last4: "8765", amountPaise: 10700,
      payee: "**********4410@cnrb", ref: "600000000103", occurredOn: "2026-11-29",
    },
    note: "Same amount and day as other payments is normal; the reference keeps them apart.",
  },
];

/*
 * The RuPay card alert as the Gmail script really receives it. getPlainBody()
 * converts the HTML: bold text gains asterisks (an opening one is sometimes
 * dropped), the date runs into "UPI Transaction...", and the reference runs
 * into "Important Note". Shape copied from a real alert (Dec 2026); every value
 * is invented.
 */
export const HDFC_CARD_PLAIN_EMAIL: EmailFixture[] = [
  {
    id: "email-card-plain-001", fromName: "HDFC Bank InstaAlerts", receivedAt: "2026-12-15T21:05:00+05:30",
    body:
      "Dear Customer,\n\nGreetings from HDFC Bank!\n\n" +
      "Transaction Details:Rs.589.59* has been *debited* from your *RuPay Credit \nCard (ending 8765)*\n" +
      "Paid to *********test@hdfcbank*\nDate: \n\n\n*15-12-26UPI Transaction Reference Number: 600000000106Important Note:*\n" +
      "If *you made this transaction,* no action is needed.\nIf *you did not make this transaction,* please act *immediately.* " +
      "Your *safety \nand trust* are very important to us. Never share your OTP, PIN, CVV or password with anyone.",
    expect: {
      kind: "debit", channel: "card_upi", instrument: "card", last4: "8765", amountPaise: 58959,
      payee: "********test@hdfcbank", ref: "600000000106", occurredOn: "2026-12-15",
    },
    note:
      "Bold adds one asterisk on EACH side of the UPI ID: a real alert shows 9 asterisks rendered and " +
      "'**********...*' (10 + 1) in plain text. So 9 + 1 here means 8 hidden characters.",
  },
];

/*
 * Savings-account emails. Layout copied from real alerts the Gmail forwarder
 * delivered (getPlainBody output, Sept 2026), including where the bank breaks
 * lines and the tracking link under the banner. Every value is invented:
 * account 4321, made-up VPAs and names, fake references. NPCI BHIM's cashback
 * ID is a public system address and is kept as format.
 */

const BANNER = " HDFC BANK \n<https://trkt.example.com/v1/r/AbC123%2FdEf456> \nDear Customer,\n\n";
const FOOTER = "\nWarm regards,\nHDFC Bank \nFor more details on Service charges and Fees, * click here.* \n<https://trkt.example.com/v1/r/XyZ789> \n\u00a9 HDFC Bank ";

/** UPI payment from the savings account. The VPA wraps onto its own line. */
const savingsDebitEmail = (amount: string, vpa: string, name: string, date: string, ref: string): string =>
  BANNER + "Greetings from HDFC Bank!\n\n" +
  `Rs.${amount} is debited from your account ending 4321 towards VPA \n${vpa} (${name}) on ${date}.\n\n` +
  `UPI transaction reference no.: ${ref}.\n\n` +
  "If you did not authorize this transaction, please report it immediately at: \n" +
  "a. When in India (Toll free): 1800 258 6161 \nb. When abroad: 9122 61606160 \nc. Or SMS 'BLOCK UPI' to 7308080808.\n\n" +
  "We're here to support you in every step of the way.\n" + FOOTER;

/** UPI money received into the savings account. */
const savingsCreditEmail = (amount: string, sender: string, vpa: string, date: string, ref: string): string =>
  BANNER + "Greetings from HDFC Bank!\n\n" +
  `We're writing to inform you that Rs.${amount} has been successfully credited to \nyour HDFC Bank account ending in 4321.\n\n` +
  `Transaction Details: \na. Date: ${date} \nb. Sender: ${sender} (VPA: ${vpa}) \nc. UPI Reference No.: ${ref} \n\n` +
  "Need Help? \nIndia (Toll-Free): 1800 258 6161 \nInternational: 91 22 6160 6160 \nOr, you can visit your nearest HDFC Bank branch. \n\n" +
  "Thank you for banking with HDFC Bank.\n" + FOOTER;

/** UPI transfer to a bank account number. No space after the date's full stop, as in the real email. */
const accountTransferEmail = (amount: string, toLast4: string, date: string, ref: string, star = "*"): string =>
  BANNER + `Rs.${amount} has been debited from account 4321 to account ${star}${toLast4} on \n${date}.Your UPI transaction reference number is ${ref}.\n\n` +
  "Please call on 18002586161 to report if this transaction was not authorized \nby you.\n" + FOOTER;

export const HDFC_SAVINGS_EMAIL: EmailFixture[] = [
  {
    id: "email-savings-debit-001", fromName: "HDFC Bank InstaAlerts", receivedAt: "2026-09-16T09:41:00+05:30",
    body: savingsDebitEmail("139.00", "paytmqr1example@ptys", "Sample Sweets", "16-09-26", "600000000201"),
    expect: {
      kind: "debit", channel: "upi", instrument: "account", last4: "4321", amountPaise: 13900,
      payee: "paytmqr1example@ptys (Sample Sweets)", ref: "600000000201", occurredOn: "2026-09-16",
    },
    note: "The full UPI ID and the shop's name: the most specific payee any HDFC alert gives.",
  },
  {
    id: "email-savings-debit-002", fromName: "HDFC Bank InstaAlerts", receivedAt: "2026-09-17T10:15:00+05:30",
    body: savingsDebitEmail("1,05,000.00", "BHARATPE9000000001@yesbankltd", "EXAMPLE PHARMA", "17-09-26", "600000000202"),
    expect: {
      kind: "debit", channel: "upi", instrument: "account", last4: "4321", amountPaise: 10500000,
      payee: "BHARATPE9000000001@yesbankltd (EXAMPLE PHARMA)", ref: "600000000202", occurredOn: "2026-09-17",
    },
    note: "Upper-case UPI IDs occur; the payee key lower-cases them. Lakh commas parse.",
  },
  {
    id: "email-savings-debit-003", fromName: "HDFC Bank InstaAlerts", receivedAt: "2026-09-18T20:02:00+05:30",
    body: savingsDebitEmail("4.00", "m1example@ybl", "Example Biryani (Indiranagar)", "18-09-26", "600000000203"),
    expect: {
      kind: "debit", channel: "upi", instrument: "account", last4: "4321", amountPaise: 400,
      payee: "m1example@ybl (Example Biryani (Indiranagar))", ref: "600000000203", occurredOn: "2026-09-18",
    },
    note: "A name can contain brackets; the name runs to the last bracket before the date.",
  },
  {
    id: "email-savings-credit-001", fromName: "HDFC Bank InstaAlerts", receivedAt: "2026-09-17T11:03:00+05:30",
    body: savingsCreditEmail("12.00", "NPCI BHIM", "bhimcashback@hdfcbank", "17-09-26", "600000000204"),
    expect: {
      kind: "credit", channel: "upi", instrument: "account", last4: "4321", amountPaise: 1200,
      payee: "bhimcashback@hdfcbank (NPCI BHIM)", ref: "600000000204", occurredOn: "2026-09-17",
    },
    note: "The payee is written UPI-ID-first, like the debit email, so both key the same way.",
  },
  {
    id: "email-account-transfer-001", fromName: "HDFC Bank InstaAlerts", receivedAt: "2026-09-24T15:30:00+05:30",
    body: accountTransferEmail("5000.00", "9876", "24-09-26", "600000000205"),
    expect: {
      kind: "debit", channel: "upi", instrument: "account", last4: "4321", amountPaise: 500000,
      payee: "account *9876", ref: "600000000205", occurredOn: "2026-09-24",
    },
  },
  {
    id: "email-account-transfer-002", fromName: "HDFC Bank InstaAlerts", receivedAt: "2026-11-06T12:00:00+05:30",
    body: accountTransferEmail("12500.00", "9876", "06-11-26", "600000000206", ""),
    expect: {
      kind: "debit", channel: "upi", instrument: "account", last4: "4321", amountPaise: 1250000,
      payee: "account *9876", ref: "600000000206", occurredOn: "2026-11-06",
    },
    note: "Some transfer emails print the destination account without the asterisk (seen Nov 2026).",
  },
];

/** HDFC emails that are not alerts. They are ignored, not stored as unparsed. */
export const HDFC_NOT_ALERTS: { id: string; sender: string; body: string }[] = [
  {
    id: "newsletter",
    sender: "HDFC Bank <information@hdfcbank.bank.in>",
    body: "Hello, If your email software can't display HTML emails. You can view the newsletter by clicking here: <https://example.com/n> Copy and paste the following link in your browser to unsubscribe.",
  },
  {
    id: "card-statement",
    sender: "HDFC Bank Cards <Emailstatements.cards@hdfcbank.bank.in>",
    body: " Common statement template Hey, CUSTOMER NAME Here's the e-statement for your UPI RuPay Credit Card Your latest eStatement (or duplicate statement, as requested by you) is attached with this mail.",
  },
];

/** Email formats still needed before their parsers are written. Not used by tests. */
export const PENDING_EMAIL_FORMATS = [
  "Card bill payment and other non-UPI debits from the savings account.",
  "NEFT/IMPS credit emails (salary).",
];
