import { supabase } from "@/lib/supabase/client";
import { matchKeys } from "@/features/money/parse";
import type { Budget, Category, Txn } from "./derived";
import type { KnownBalance } from "./balance";
import { currentUserId } from "@/lib/supabase/session";
import { PAGE_ROWS } from "@/lib/query/limits";

/** Payee grouping needs the whole inbox at once. 1000 is also Supabase's default cap on rows per request. */
const INBOX_LIMIT = PAGE_ROWS;
const TXN_COLUMNS =
  "id, direction, amount_paise, occurred_on, payee_raw, payee_key, match_keys, status, category_id, filed_by, filed_at, created_at, received_at, note, source, channel, instrument, last4";

export type InboxTxn = Txn & {
  channel: string;
  instrument: string;
  last4: string | null;
  matchKeys: string[];
  /** When the bank's alert arrived; stands in for the payment time (see describe.formatWhen). */
  receivedAt: string | null;
  note: string | null;
};

function toTxn(r: Record<string, unknown>): InboxTxn {
  return {
    id: r.id as string,
    direction: r.direction as Txn["direction"],
    amountPaise: Number(r.amount_paise), // bigint arrives as a string or number
    occurredOn: r.occurred_on as string,
    payeeRaw: (r.payee_raw as string) ?? "",
    payeeKey: (r.payee_key as string) ?? "",
    status: r.status as Txn["status"],
    categoryId: (r.category_id as string | null) ?? null,
    filedBy: (r.filed_by as Txn["filedBy"]) ?? null,
    filedAt: (r.filed_at as string | null) ?? null,
    createdAt: r.created_at as string,
    source: r.source as string,
    channel: r.channel as string,
    instrument: r.instrument as string,
    last4: (r.last4 as string | null) ?? null,
    matchKeys: (r.match_keys as string[] | null) ?? [],
    receivedAt: (r.received_at as string | null) ?? null,
    note: (r.note as string | null) ?? null,
  };
}

/**
 * Payments waiting to be sorted (RLS-scoped to own rows). The screen orders
 * them latest first (latestFirst), so it loads the whole inbox rather than a page.
 */
export async function fetchInbox(): Promise<InboxTxn[]> {
  const { data, error } = await supabase
    .from("transactions")
    .select(TXN_COLUMNS)
    .eq("status", "inbox")
    .order("occurred_on", { ascending: false })
    .limit(INBOX_LIMIT);
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map(toTxn);
}

/** How many payments are waiting, for the Today card. */
export async function fetchInboxCount(): Promise<number> {
  const { count, error } = await supabase.from("transactions").select("id", { count: "exact", head: true }).eq("status", "inbox");
  if (error) throw error;
  return count ?? 0;
}

/** Every payment since a date (for this month's summary and the rule count). */
export async function fetchSince(since: string): Promise<InboxTxn[]> {
  const { data, error } = await supabase
    .from("transactions")
    .select(TXN_COLUMNS)
    .gte("occurred_on", since)
    .order("occurred_on", { ascending: false })
    .limit(PAGE_ROWS);
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map(toTxn);
}

export async function fetchCategories(): Promise<Category[]> {
  const { data, error } = await supabase.from("categories").select("id, name, color, kind").order("name");
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    color: r.color as string,
    kind: r.kind as Category["kind"],
  }));
}

export async function fetchBudgets(): Promise<Budget[]> {
  const { data, error } = await supabase.from("budgets").select("category_id, amount_paise");
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map((r) => ({ categoryId: r.category_id as string, amountPaise: Number(r.amount_paise) }));
}

export async function createCategory(name: string, kind: Category["kind"] = "expense"): Promise<Category> {
  const uid = await currentUserId();
  const { data, error } = await supabase
    .from("categories")
    .insert({ user_id: uid, name: name.trim(), kind })
    .select("id, name, color, kind")
    .single();
  if (error) throw error;
  const r = data as Record<string, unknown>;
  return { id: r.id as string, name: r.name as string, color: r.color as string, kind: r.kind as Category["kind"] };
}

/**
 * `createdRuleKeys` lists only the rules this filing made (not ones it moved);
 * undo deletes those. A rule for money coming in arrives as "credit|<key>":
 * pass the list back unchanged.
 */
export type FileResult = { filedIds: string[]; rule: boolean; createdRuleKeys: string[] };
const toFileResult = (d: Record<string, unknown>): FileResult => ({
  filedIds: d.filed_ids as string[],
  rule: d.rule as boolean,
  createdRuleKeys: Array.isArray(d.rules_created) ? (d.rules_created as string[]) : [],
});

/** Files a payment; with `remember`, also the payee's other inbox payments and every future one. */
export async function fileTransaction(id: string, categoryId: string, remember: boolean): Promise<FileResult> {
  const { data, error } = await supabase.rpc("fn_file_transaction", { p_id: id, p_category_id: categoryId, p_remember: remember });
  if (error) throw error;
  return toFileResult(data);
}

/** Marks a payment as a transfer (between you two, a card bill, an investment): never counted as spending. */
export async function markTransfer(id: string, remember: boolean): Promise<FileResult> {
  const { data, error } = await supabase.rpc("fn_mark_transfer", { p_id: id, p_remember: remember });
  if (error) throw error;
  return toFileResult(data);
}

/** Undo: back to the inbox, and drop the rules that filing created (its `createdRuleKeys`, unchanged). */
export async function unfileTransactions(ids: string[], ruleKeys: string[]): Promise<number> {
  const { data, error } = await supabase.rpc("fn_unfile_transactions", { p_ids: ids, p_rule_keys: ruleKeys });
  if (error) throw error;
  return data as number;
}

/** Every payment with occurred_on in [from, to], newest first (one month is ~200 rows). */
export async function fetchRange(from: string, to: string): Promise<InboxTxn[]> {
  const { data, error } = await supabase
    .from("transactions")
    .select(TXN_COLUMNS)
    .gte("occurred_on", from)
    .lte("occurred_on", to)
    .order("occurred_on", { ascending: false })
    .limit(INBOX_LIMIT);
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map(toTxn);
}

export type PaymentDetail = InboxTxn & { rawBody: string | null };

/** One payment, with the bank's alert text while it is kept (30 days). */
export async function fetchTransaction(id: string): Promise<PaymentDetail> {
  const { data, error } = await supabase.from("transactions").select(`${TXN_COLUMNS}, raw_body`).eq("id", id).single();
  if (error) throw error;
  const r = data as Record<string, unknown>;
  return { ...toTxn(r), rawBody: (r.raw_body as string | null) ?? null };
}

export type PayeeHistory = {
  payments: number;
  totalPaise: number;
  lastOn: string | null;
  recent: { id: string; occurredOn: string; amountPaise: number; direction: "debit" | "credit"; status: Txn["status"]; categoryId: string | null }[];
};

/** Other payments to the same payee, in any of its forms (fn_payee_history). */
export async function fetchPayeeHistory(id: string, limit = 5): Promise<PayeeHistory> {
  const { data, error } = await supabase.rpc("fn_payee_history", { p_id: id, p_limit: limit });
  if (error) throw error;
  const d = data as Record<string, unknown>;
  return {
    payments: Number(d.payments),
    totalPaise: Number(d.total_paise),
    lastOn: (d.last_on as string | null) ?? null,
    recent: ((d.recent as Record<string, unknown>[]) ?? []).map((x) => ({
      id: x.id as string,
      occurredOn: x.occurred_on as string,
      amountPaise: Number(x.amount_paise),
      direction: x.direction as "debit" | "credit",
      status: x.status as Txn["status"],
      categoryId: (x.category_id as string | null) ?? null,
    })),
  };
}

export async function setNote(id: string, note: string): Promise<void> {
  const { error } = await supabase.rpc("fn_set_transaction_note", { p_id: id, p_note: note });
  if (error) throw error;
}

/** "Not spending". Returns what the payment was, so undo can put it back. */
export async function ignoreTransaction(id: string): Promise<{ prevStatus: Txn["status"]; prevCategoryId: string | null }> {
  const { data, error } = await supabase.rpc("fn_ignore_transaction", { p_id: id });
  if (error) throw error;
  const d = data as Record<string, unknown>;
  return { prevStatus: d.prev_status as Txn["status"], prevCategoryId: (d.prev_category_id as string | null) ?? null };
}

export type ManualInput = {
  direction: "debit" | "credit";
  amountPaise: number;
  occurredOn: string;
  payee: string;
  categoryId: string | null;
  note: string;
};

/** The RPC arguments shared by add and edit. Keys come from the same matchKeys() the bank alerts use. */
const manualArgs = (m: ManualInput) => ({
  p_direction: m.direction,
  p_amount_paise: m.amountPaise,
  p_occurred_on: m.occurredOn,
  p_payee: m.payee.trim(),
  p_category_id: m.categoryId,
  p_note: m.note,
  p_match_keys: matchKeys(m.payee, "email").slice(0, 5),
});

/** Adds a cash payment. */
export async function addManual(m: ManualInput): Promise<string> {
  const { data, error } = await supabase.rpc("fn_add_manual_transaction", manualArgs(m));
  if (error) throw error;
  return data as string;
}

export async function updateManual(id: string, m: ManualInput): Promise<void> {
  const { error } = await supabase.rpc("fn_update_manual_transaction", { p_id: id, ...manualArgs(m) });
  if (error) throw error;
}

export async function deleteManual(id: string): Promise<void> {
  const { error } = await supabase.rpc("fn_delete_manual_transaction", { p_id: id });
  if (error) throw error;
}

/** The known bank balances (PLAN-balance.md), latest first. */
export async function fetchKnownBalances(): Promise<KnownBalance[]> {
  const { data, error } = await supabase
    .from("account_balances")
    .select("last4, balance_paise, as_of, source, expected_paise, covered_from")
    .order("as_of", { ascending: false })
    .limit(20);
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map((r) => ({
    last4: r.last4 as string,
    balancePaise: Number(r.balance_paise),
    asOf: new Date(r.as_of as string).toISOString(),
    source: r.source as KnownBalance["source"],
    expectedPaise: r.expected_paise === null || r.expected_paise === undefined ? null : Number(r.expected_paise),
    coveredFrom: (r.covered_from as string | null) ?? null,
  }));
}

/** Saves what the bank app shows right now, with what Habiteer expected, so the difference shows. */
export async function saveKnownBalance(b: { last4: string; balancePaise: number; expectedPaise: number | null }): Promise<void> {
  const uid = await currentUserId();
  const { error } = await supabase.from("account_balances").insert({
    user_id: uid,
    last4: b.last4,
    balance_paise: b.balancePaise,
    as_of: new Date().toISOString(),
    source: "you",
    expected_paise: b.expectedPaise,
  });
  if (error) throw error;
}
