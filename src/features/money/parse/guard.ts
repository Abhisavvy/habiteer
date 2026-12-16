/**
 * Applies to messages NO parser recognised. A recognised alert is stored as
 * its matched text only (ParsedTxn.evidence), so a footer like "never share
 * your OTP" can neither leak nor get a real payment dropped. An unrecognised
 * message that trips this guard is withheld: its text is never stored.
 *
 * Broad on purpose, since it only ever withholds unknown text:
 * - "\botp" has no closing boundary, so "OTP482913" and "OTPs" match.
 * - one-time password / passcode / PIN, password, passcode, verification code.
 * "one time" alone is NOT matched; "one time payment" is ordinary text.
 */
const SENSITIVE = /\botp|\bone[\s-]?time\s+(?:pass(?:word|code)|pin)\b|\bpass(?:word|code)\b|\bverification\s+code\b/i;

/** True when an unrecognised message must not be stored or forwarded. */
export function isSensitive(body: string): boolean {
  return SENSITIVE.test(body);
}
