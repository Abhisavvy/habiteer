import { isSensitive } from "./guard";
import { parseHdfcEmail } from "./hdfcEmail";
import { parseHdfcSms } from "./hdfcSms";
import type { InboundMessage, ParseResult } from "./types";

export * from "./types";
export { isSensitive } from "./guard";
export { holderKey, matchKeys, payeeKey, preferPayee } from "./payeeKey";

type BankParser = {
  bank: string;
  /** TRAI sender IDs look like "AX-HDFCBK-S": a 2-letter route, the header, an optional type suffix. */
  smsSender: RegExp;
  /** Matched against the email From header. */
  emailSender: RegExp;
  parseSms: (body: string, receivedAt: string) => ParseResult;
  parseEmail: (body: string, receivedAt: string) => ParseResult;
};

/** One entry per bank. A second bank becomes a second entry. */
const BANKS: BankParser[] = [
  {
    bank: "hdfc",
    smsSender: /^[A-Z]{2}-HDFCBK(?:-[A-Z])?$/i,
    emailSender: /@hdfcbank\.(?:net|com|bank\.in)>?\s*$/i,
    parseSms: parseHdfcSms,
    parseEmail: parseHdfcEmail,
  },
];

/** The bank a sender belongs to, or undefined when the sender is not on the allowlist. */
export function bankFor(source: InboundMessage["source"], sender: string): string | undefined {
  const s = sender.trim();
  return BANKS.find((b) => (source === "sms" ? b.smsSender : b.emailSender).test(s))?.bank;
}

/**
 * Parses one bank message.
 *
 * A recognised alert returns its fields plus `evidence` (the matched text
 * only), so nothing around it, such as a footer about OTPs, is ever stored.
 * An unrecognised message that looks like it carries a secret returns
 * `{ kind: "ignore", reason: "otp" }` and must be withheld. Any other
 * unrecognised message returns null and is kept for a future parser.
 */
export function parseMessage(msg: InboundMessage): ParseResult {
  const bank = BANKS.find((b) => (msg.source === "sms" ? b.smsSender : b.emailSender).test(msg.sender.trim()));
  const parsed = bank ? (msg.source === "sms" ? bank.parseSms : bank.parseEmail)(msg.body, msg.receivedAt) : null;
  if (parsed) return parsed;
  return isSensitive(msg.body) ? { kind: "ignore", reason: "otp" } : null;
}
