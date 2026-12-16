import { collapseWhitespace } from "./normalize";
import type { MessageSource } from "./types";

/** A UPI ID with its front masked: "******7731@ybl" (email) or "*LINE@ybl" (SMS). */
const MASKED_VPA = /^(\*+)([^*@\s]+)@(\S+)$/;
/** A full UPI ID: "zepto.easebuzz@axisbank". */
const FULL_VPA = /^[^\s@*]+@\S+$/;
/** A full UPI ID followed by the account holder's name, as savings-account emails write it: "paytmqr1@ptys (Sample Sweets)". */
const VPA_WITH_NAME = /^([^\s@*()]+@[^\s()]+)\s+\((.*)\)$/;
/** A masked UPI ID followed by the holder's name, as savings emails write it from Dec 2026: "******7731@ybl (SAMPLE SHOP)". */
const MASKED_WITH_NAME = /^(\*+)([^*@\s]+)@(\S+)\s+\((.*)\)$/;

/**
 * The key payee rules match on.
 *
 * - Email masks keep one asterisk per hidden character, so the hidden length is
 *   part of the key: "******7731@ybl" -> "mask:6:7731@ybl".
 * - SMS masks collapse to a single "*", so the length is unknown:
 *   "*LINE@ybl" -> "mask:?:line@ybl".
 * - Full UPI IDs, with or without "(Name)" after them -> "vpa:<id>". The name
 *   is left out, so a shop that renames itself keeps its rule.
 * - Masked IDs with "(Name)" after them key like masked IDs; the name is left out.
 * - Names -> "name:<words>". All lower-cased.
 * @returns "" for an empty payee.
 */
export function payeeKey(payee: string, source: MessageSource): string {
  const p = collapseWhitespace(payee);
  if (!p) return "";
  const masked = MASKED_VPA.exec(p);
  if (masked) {
    const hidden = source === "email" ? String(masked[1].length) : "?";
    return `mask:${hidden}:${masked[2].toLowerCase()}@${masked[3].toLowerCase()}`;
  }
  const named = VPA_WITH_NAME.exec(p);
  if (named) return `vpa:${named[1].toLowerCase()}`;
  const maskedNamed = MASKED_WITH_NAME.exec(p);
  if (maskedNamed) {
    const hidden = source === "email" ? String(maskedNamed[1].length) : "?";
    return `mask:${hidden}:${maskedNamed[2].toLowerCase()}@${maskedNamed[3].toLowerCase()}`;
  }
  if (FULL_VPA.test(p)) return `vpa:${p.toLowerCase()}`;
  return `name:${p.toLowerCase()}`;
}

const HONORIFIC = /^(?:mr|mrs|ms|miss|dr|shri|smt)\.?\s+/i;
/** HDFC's SMS cuts payee names at 25 characters; name keys cut there too, so SMS and email names meet. */
const NAME_KEY_CHARS = 25;

/**
 * The holder's name as a rule key: lower-cased, honorific dropped, cut to 25
 * characters. Null when fewer than 4 letters, which is too little to tell
 * people apart.
 */
export function holderKey(name: string): string | null {
  const n = collapseWhitespace(name).toLowerCase().replace(HONORIFIC, "").slice(0, NAME_KEY_CHARS).trim();
  if (n.replace(/[^a-z]/g, "").length < 4) return null;
  return `name:${n}`;
}

/**
 * Every key that identifies a payee, most specific first. Rules match on any
 * of them, and the first key with a rule wins:
 *   1. the exact key (payeeKey);
 *   2. for a full UPI ID, its masked form, "mask:<hidden length>:<last 4>@<domain>",
 *      which is exactly what the card alert shows for the same shop;
 *   3. the holder's name (from "(Name)" or a plain SMS name), via holderKey.
 * So one sort covers a shop paid by card and from the account, a shop with
 * several QR codes under one name, and the SMS and email forms of a name.
 */
export function matchKeys(payee: string, source: MessageSource): string[] {
  const p = collapseWhitespace(payee);
  if (!p) return [];
  const keys = [payeeKey(p, source)];

  const named = VPA_WITH_NAME.exec(p);
  const fullId = named ? named[1] : FULL_VPA.test(p) ? p : null;
  if (fullId) {
    const at = fullId.lastIndexOf("@");
    const local = fullId.slice(0, at);
    if (local.length > 4) keys.push(`mask:${local.length - 4}:${local.slice(-4).toLowerCase()}@${fullId.slice(at + 1).toLowerCase()}`);
  }

  const holder = named?.[2] ?? MASKED_WITH_NAME.exec(p)?.[4] ?? (/[@*]/.test(p) ? null : p);
  const hk = holder ? holderKey(holder) : null;
  if (hk) keys.push(hk);

  return [...new Set(keys.filter((k) => k !== ""))];
}

/** Rank for a full UPI ID: above any mask, whose rank is its asterisk count. */
const FULL_ID_RANK = 1_000_000;

/**
 * How much a payee says about who was paid. A full UPI ID ranks highest, and
 * one with the holder's name above one without. A masked ID ranks by its
 * asterisk count, so a mask that knows its length beats the SMS's single "*",
 * and a masked ID with a name beats the same mask without. A plain name ranks 0.
 */
function specificity(payee: string): number {
  const p = collapseWhitespace(payee);
  if (VPA_WITH_NAME.test(p)) return FULL_ID_RANK + 1;
  if (FULL_VPA.test(p)) return FULL_ID_RANK;
  // A masked ID with the holder's name beats the same mask without one.
  const mn = MASKED_WITH_NAME.exec(p);
  if (mn) return mn[1].length + 0.5;
  const m = MASKED_VPA.exec(p);
  return m ? m[1].length : 0;
}

/**
 * Picks the payee to keep when the SMS and the email of one payment merge.
 * The more specific one wins, whichever arrived first. On a tie the existing
 * payee stays, and an empty payee is filled.
 */
export function preferPayee(existing: string, incoming: string): string {
  if (!incoming) return existing;
  if (!existing) return incoming;
  return specificity(incoming) > specificity(existing) ? incoming : existing;
}
