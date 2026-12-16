/**
 * The ingest Edge Function's logic, as a pure function with the database
 * injected. Runs unchanged in Deno (bundled by scripts/sync-edge-shared.ts)
 * and in Vitest (with an in-memory store). Dependency-free apart from Web
 * Crypto, which both runtimes provide.
 *
 * Contract: the function never returns stored data, never stores the text of
 * a message the OTP guard flags, never stores anything from a sender off the
 * allowlist, and stores a recognised alert as its matched text only.
 */
import { MAX_BODY_CHARS, MAX_SENDER_CHARS, RAW_RETENTION_DAYS } from "../constants";
import { bankFor, matchKeys, parseMessage, payeeKey, preferPayee } from "../parse";
import type { InboundMessage, MessageSource, ParsedTxn } from "../parse";
import { pickRule, type PayeeRule } from "./rules";

export type TokenCheck = { status: "ok"; userId: string } | { status: "unknown" | "revoked" | "limited" };

/** Columns the handler writes to `transactions` (camelCase; the store maps them). */
export type TransactionRow = {
  userId: string;
  direction: "debit" | "credit";
  amountPaise: number;
  occurredOn: string;
  dateApprox: boolean;
  instrument: "account" | "card";
  last4: string;
  channel: string;
  payeeRaw: string;
  payeeKey: string;
  /** Every key that identifies the payee, most specific first (see matchKeys). */
  matchKeys: string[];
  categoryId: string | null;
  status: "inbox" | "confirmed" | "transfer";
  visibility: "private";
  source: MessageSource;
  ref: string;
  refundOfRef: string | null;
  rawBody: string;
  rawExpiresAt: string;
  receivedAt: string;
};

/** Fields the handler may change on an existing row when a better payee arrives. */
export type PayeePatch = {
  payeeRaw: string;
  payeeKey: string;
  matchKeys: string[];
  categoryId?: string | null;
  status?: "confirmed" | "transfer";
};

/**
 * Body stored in place of a withheld message. Keeps a countable trace (the
 * Sunday debrief can say "2 messages withheld") without one character of the
 * original text.
 */
export const WITHHELD_BODY = "[withheld: looked like it carried an OTP or password]";

export type UnparsedRow = {
  userId: string;
  source: MessageSource;
  sender: string;
  body: string;
  receivedAt: string;
  expiresAt: string;
};

/** Everything the handler needs from the database. The Deno wrapper implements it with the service-role client. */
export interface IngestStore {
  /** Resolves a token hash to its owner and counts the request against the hourly limit. */
  touchToken(tokenHash: string): Promise<TokenCheck>;
  /** The owner's rules on any of `keys`, in both scopes. `pickRule` chooses among them by direction. */
  findRules(userId: string, keys: string[]): Promise<PayeeRule[]>;
  findTransaction(
    userId: string,
    ref: string,
    direction: "debit" | "credit",
  ): Promise<{ id: string; payeeRaw: string; status: string; matchKeys: string[] | null } | null>;
  /** "conflict" when the unique (user_id, ref, direction) key already exists. */
  insertTransaction(row: TransactionRow): Promise<"inserted" | "conflict">;
  updatePayee(id: string, patch: PayeePatch): Promise<void>;
  insertUnparsed(row: UnparsedRow): Promise<void>;
}

export type IngestStatus =
  | "stored" | "duplicate" | "unparsed" | "ignored" | "upcoming" | "dropped" | "rejected_sender"
  | "unauthorized" | "rate_limited" | "bad_request";

export type IngestResponse = { httpStatus: number; payload: { status: IngestStatus } };

const reply = (httpStatus: number, status: IngestStatus): IngestResponse => ({ httpStatus, payload: { status } });

const TOKEN_SHAPE = /^[0-9a-f]{64}$/;
const DAY_MS = 86_400_000;

/** Lower-case hex SHA-256 of a UTF-8 string, via Web Crypto (Deno and Node 18+). */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Validates the forwarder's JSON body. Returns null when anything is off. */
function readMessage(body: unknown, now: Date): InboundMessage | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  if (b.source !== "sms" && b.source !== "email") return null;
  if (typeof b.sender !== "string" || b.sender.length === 0 || b.sender.length > MAX_SENDER_CHARS) return null;
  if (typeof b.body !== "string" || b.body.length === 0 || b.body.length > MAX_BODY_CHARS) return null;
  let receivedAt = now.toISOString();
  if (b.receivedAt !== undefined) {
    if (typeof b.receivedAt !== "string" || Number.isNaN(Date.parse(b.receivedAt))) return null;
    receivedAt = b.receivedAt;
  }
  return { source: b.source, sender: b.sender, body: b.body, receivedAt };
}

/**
 * Merges a second alert for an already-stored payment into its row. The more
 * specific payee wins, and the row keeps the identity keys of both alerts, so
 * a rule on either form finds it. If the row is still in the inbox, the rule
 * for the merged keys files it. A row already filed (by a rule or by hand)
 * keeps its category.
 */
async function mergeInto(
  existing: { id: string; payeeRaw: string; status: string; matchKeys: string[] | null },
  parsed: ParsedTxn,
  source: MessageSource,
  userId: string,
  store: Omit<IngestStore, "touchToken">,
): Promise<void> {
  const better = preferPayee(existing.payeeRaw, parsed.payee);
  const incoming = matchKeys(parsed.payee, source);
  const known = existing.matchKeys ?? [];
  // The winning payee's keys lead, so precedence follows the more specific alert.
  const keys = [...new Set(better === existing.payeeRaw ? [...known, ...incoming] : [...incoming, ...known])];
  const keysChanged = keys.length !== known.length || keys.some((k, i) => k !== known[i]);
  if (better === existing.payeeRaw && !keysChanged) return;

  const patch: PayeePatch = {
    payeeRaw: better,
    payeeKey: better === existing.payeeRaw ? (known[0] ?? payeeKey(better, source)) : payeeKey(better, source),
    matchKeys: keys,
  };
  if (existing.status === "inbox" && keys.length) {
    const rule = pickRule(await store.findRules(userId, keys), keys, parsed.kind);
    if (rule) {
      patch.categoryId = rule.categoryId;
      patch.status = rule.isTransfer ? "transfer" : "confirmed";
    }
  }
  await store.updatePayee(existing.id, patch);
}

/** Outcomes of storing one validated message; the subset of IngestStatus that answers 200. */
export type MessageOutcome = "stored" | "duplicate" | "unparsed" | "ignored" | "upcoming" | "dropped" | "rejected_sender";

/**
 * Handles one forwarded bank message.
 *
 * Order: token shape -> token lookup and rate limit -> body validation ->
 * then `ingestMessage`. A recognised alert is stored as its matched text
 * only. An unrecognised message that looks like it carries a secret is
 * withheld: only a placeholder row is kept, never its text.
 */
export async function handleIngest(
  req: { token: string; body: unknown; now: Date },
  store: IngestStore,
): Promise<IngestResponse> {
  if (!TOKEN_SHAPE.test(req.token)) return reply(401, "unauthorized");

  const check = await store.touchToken(await sha256Hex(req.token));
  if (check.status === "limited") return reply(429, "rate_limited");
  if (check.status !== "ok") return reply(401, "unauthorized");

  const msg = readMessage(req.body, req.now);
  if (!msg) return reply(400, "bad_request");

  return reply(200, await ingestMessage(check.userId, msg, req.now, store));
}

/**
 * Stores one validated message for a known user: sender allowlist -> parse ->
 * store. `handleIngest` calls it after the token check; the replay script
 * calls it directly for messages already in `unparsed_messages`.
 *
 * @param opts.keepUnparsed false to report an unknown format without writing
 *   a new unparsed row (the replay keeps the row it already has). Default true.
 */
export async function ingestMessage(
  userId: string,
  msg: InboundMessage,
  now: Date,
  store: Omit<IngestStore, "touchToken">,
  opts: { keepUnparsed?: boolean } = {},
): Promise<MessageOutcome> {
  if (!bankFor(msg.source, msg.sender)) return "rejected_sender";

  const expiresAt = new Date(now.getTime() + RAW_RETENTION_DAYS * DAY_MS).toISOString();
  const parsed = parseMessage(msg);

  if (parsed === null || (parsed.kind === "ignore" && parsed.reason === "otp")) {
    const withheld = parsed !== null;
    if (opts.keepUnparsed !== false) {
      await store.insertUnparsed({
        userId, source: msg.source, sender: msg.sender, body: withheld ? WITHHELD_BODY : msg.body,
        receivedAt: msg.receivedAt, expiresAt,
      });
    }
    return withheld ? "dropped" : "unparsed";
  }
  if (parsed.kind === "ignore") return "ignored";
  if (parsed.kind === "upcoming") return "upcoming";

  const existing = await store.findTransaction(userId, parsed.ref, parsed.kind);
  if (existing) {
    await mergeInto(existing, parsed, msg.source, userId, store);
    return "duplicate";
  }

  const key = payeeKey(parsed.payee, msg.source);
  const keys = matchKeys(parsed.payee, msg.source);
  const rule = keys.length ? pickRule(await store.findRules(userId, keys), keys, parsed.kind) : null;
  const result = await store.insertTransaction({
    userId,
    direction: parsed.kind,
    amountPaise: parsed.amountPaise,
    occurredOn: parsed.occurredOn,
    dateApprox: false,
    instrument: parsed.instrument,
    last4: parsed.last4,
    channel: parsed.channel,
    payeeRaw: parsed.payee,
    payeeKey: key,
    matchKeys: keys,
    categoryId: rule?.categoryId ?? null,
    status: rule ? (rule.isTransfer ? "transfer" : "confirmed") : "inbox",
    visibility: "private",
    source: msg.source,
    ref: parsed.ref,
    refundOfRef: parsed.refundOf?.ref ?? null,
    rawBody: parsed.evidence,
    rawExpiresAt: expiresAt,
    receivedAt: msg.receivedAt,
  });
  if (result === "inserted") return "stored";

  // Lost a race with the other alert for this payment: merge into its row.
  const raced = await store.findTransaction(userId, parsed.ref, parsed.kind);
  if (raced) await mergeInto(raced, parsed, msg.source, userId, store);
  return "duplicate";
}
