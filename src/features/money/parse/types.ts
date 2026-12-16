/**
 * Shapes shared by the money parser, the ingest handler and the tests.
 * Zero dependencies: the Edge Function bundles this folder as-is.
 */

export type MessageSource = "sms" | "email";

/** One bank message as a forwarder delivers it. */
export type InboundMessage = {
  source: MessageSource;
  /** SMS sender ID (e.g. "AX-HDFCBK-S") or the email From header. */
  sender: string;
  body: string;
  /** When the phone or mailbox received it, ISO 8601. */
  receivedAt: string;
};

export type Channel = "upi" | "upi_mandate" | "card_upi" | "neft" | "card_refund";

/** A real movement of money. Amounts are integer paise; dates are IST calendar dates. */
export type ParsedTxn = {
  kind: "debit" | "credit";
  channel: Channel;
  instrument: "account" | "card";
  last4: string;
  amountPaise: number;
  payee: string;
  /** Bank reference or UPI RRN. With `kind`, the dedupe key. */
  ref: string;
  occurredOn: string;
  balancePaise?: number;
  refundOf?: { ref: string; on: string };
  /**
   * The matched alert text, whitespace collapsed. Stored as raw_body instead of
   * the whole message, so footers ("never share your OTP...") and anything
   * else around the alert never reach the database.
   */
  evidence: string;
};

/** A notice that money WILL move. Never booked as a transaction. */
export type ParsedUpcoming = { kind: "upcoming"; amountPaise: number; payee: string; dueOn: string };

export type ParsedIgnore = { kind: "ignore"; reason: "declined" | "info" | "otp" };

/**
 * `null` means "a bank message in a format no parser knows yet".
 * `{ kind: "ignore", reason: "otp" }` means an unrecognised message that looks
 * like it carries a secret; it must not be stored.
 */
export type ParseResult = ParsedTxn | ParsedUpcoming | ParsedIgnore | null;
