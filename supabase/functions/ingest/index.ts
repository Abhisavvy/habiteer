/**
 * ingest — receives bank alerts from the forwarders (MacroDroid, the Gmail
 * Apps Script) and stores them as transactions. Deno, Supabase Edge Runtime.
 *
 * This file is a thin adapter. All logic lives in
 * src/features/money/ingest/handler.ts (tested in Vitest) and arrives here
 * through the generated bundle ../_shared/money.js. After changing anything
 * under src/features/money, run `npm run edge:sync`.
 *
 * Deployed with --no-verify-jwt: forwarders have no user session. The
 * x-ingest-token header is the credential, checked inside handleIngest.
 * The service-role key exists only in this function's environment.
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { handleIngest, INGEST_RATE_LIMIT_PER_HOUR } from "../_shared/money.js";

/** Requests larger than this are refused before parsing. An alert email's plain text is a few KB. */
const MAX_REQUEST_BYTES = 64 * 1024;

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Direction = "debit" | "credit";

const store = {
  async touchToken(tokenHash: string) {
    const { data, error } = await db.rpc("fn_ingest_touch", {
      p_token_hash: tokenHash,
      p_limit_per_hour: INGEST_RATE_LIMIT_PER_HOUR,
    });
    if (error) throw new Error(`fn_ingest_touch: ${error.message}`);
    return data.status === "ok" ? { status: "ok", userId: data.user_id } : { status: data.status };
  },

  async findRule(userId: string, keys: string[]) {
    const { data, error } = await db
      .from("payee_rules")
      .select("match_key, category_id, is_transfer")
      .eq("user_id", userId)
      .in("match_key", keys);
    if (error) throw new Error(`payee_rules: ${error.message}`);
    // The most specific key with a rule wins (keys are most specific first).
    const rows = (data ?? []) as { match_key: string; category_id: string | null; is_transfer: boolean }[];
    const best = keys.map((k) => rows.find((r) => r.match_key === k)).find((r) => r !== undefined);
    return best ? { categoryId: best.category_id, isTransfer: best.is_transfer } : null;
  },

  async findTransaction(userId: string, ref: string, direction: Direction) {
    const { data, error } = await db
      .from("transactions")
      .select("id, payee_raw, status, match_keys")
      .eq("user_id", userId)
      .eq("ref", ref)
      .eq("direction", direction)
      .maybeSingle();
    if (error) throw new Error(`transactions select: ${error.message}`);
    return data
      ? { id: data.id, payeeRaw: data.payee_raw, status: data.status, matchKeys: (data.match_keys as string[] | null) ?? null }
      : null;
  },

  // deno-lint-ignore no-explicit-any
  async insertTransaction(row: any) {
    const { error } = await db.from("transactions").insert({
      user_id: row.userId,
      direction: row.direction,
      amount_paise: row.amountPaise,
      occurred_on: row.occurredOn,
      date_approx: row.dateApprox,
      instrument: row.instrument,
      last4: row.last4,
      channel: row.channel,
      payee_raw: row.payeeRaw,
      payee_key: row.payeeKey,
      match_keys: row.matchKeys,
      category_id: row.categoryId,
      status: row.status,
      visibility: row.visibility,
      source: row.source,
      ref: row.ref,
      refund_of_ref: row.refundOfRef,
      raw_body: row.rawBody,
      raw_expires_at: row.rawExpiresAt,
      received_at: row.receivedAt,
    });
    if (error?.code === "23505") return "conflict"; // unique (user_id, ref, direction)
    if (error) throw new Error(`transactions insert: ${error.message}`);
    return "inserted";
  },

  async updatePayee(
    id: string,
    patch: { payeeRaw: string; payeeKey: string; matchKeys: string[]; categoryId?: string | null; status?: string },
  ) {
    const update: Record<string, unknown> = {
      payee_raw: patch.payeeRaw,
      payee_key: patch.payeeKey,
      match_keys: patch.matchKeys,
    };
    if (patch.status !== undefined) {
      update.status = patch.status;
      update.category_id = patch.categoryId ?? null;
    }
    const { error } = await db.from("transactions").update(update).eq("id", id);
    if (error) throw new Error(`transactions update: ${error.message}`);
  },

  // deno-lint-ignore no-explicit-any
  async insertUnparsed(row: any) {
    const { error } = await db.from("unparsed_messages").insert({
      user_id: row.userId,
      source: row.source,
      sender: row.sender,
      body: row.body,
      received_at: row.receivedAt,
      expires_at: row.expiresAt,
    });
    if (error) throw new Error(`unparsed_messages insert: ${error.message}`);
  },
};

/**
 * Reads the request body as text, stopping as soon as it passes `max` bytes.
 * A chunked request carries no content-length, so the header check alone
 * cannot bound memory.
 */
async function readCapped(req: Request, max: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

function json(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { status: "method_not_allowed" });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_REQUEST_BYTES) return json(413, { status: "too_large" });

  // JSON from the Gmail script. Form fields from MacroDroid, because an SMS
  // body with line breaks or quotes cannot be pasted into a JSON template safely.
  let body: unknown;
  try {
    const text = await readCapped(req, MAX_REQUEST_BYTES);
    if (text === null) return json(413, { status: "too_large" });
    const type = req.headers.get("content-type") ?? "";
    body = type.includes("application/x-www-form-urlencoded")
      ? Object.fromEntries(new URLSearchParams(text))
      : JSON.parse(text);
  } catch {
    return json(400, { status: "bad_request" });
  }

  try {
    const res = await handleIngest({ token: req.headers.get("x-ingest-token") ?? "", body, now: new Date() }, store);
    return json(res.httpStatus, res.payload);
  } catch (err) {
    // Log the failure, never the message body: it is bank text.
    console.error("ingest failed:", (err as Error).message);
    return json(500, { status: "error" });
  }
});
