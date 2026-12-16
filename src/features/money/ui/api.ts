import { supabase } from "@/lib/supabase/client";
import type { Budget, Category, Txn } from "./derived";

/** Payee grouping needs the whole inbox at once. 1000 is also Supabase's default cap on rows per request. */
const INBOX_LIMIT = 1000;
const TXN_COLUMNS = "id, direction, amount_paise, occurred_on, payee_raw, payee_key, match_keys, status, category_id, filed_by, filed_at, created_at, source, channel, instrument, last4";

export type InboxTxn = Txn & { channel: string; instrument: string; last4: string | null; matchKeys: string[] };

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
  };
}

/**
 * Payments waiting to be sorted (RLS-scoped to own rows). The screen orders
 * them by payee (sortByPayee), so it loads the whole inbox rather than a page.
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
    .limit(1000);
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

export async function createCategory(name: string): Promise<Category> {
  const { data: u, error: ue } = await supabase.auth.getUser();
  if (ue) throw ue;
  const { data, error } = await supabase
    .from("categories")
    .insert({ user_id: u.user!.id, name: name.trim(), kind: "expense" })
    .select("id, name, color, kind")
    .single();
  if (error) throw error;
  const r = data as Record<string, unknown>;
  return { id: r.id as string, name: r.name as string, color: r.color as string, kind: r.kind as Category["kind"] };
}

/** `createdRuleKeys` lists only the rules this filing made (not ones it moved); undo deletes those. */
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

/** Undo: back to the inbox, and drop the rules that filing created. */
export async function unfileTransactions(ids: string[], ruleKeys: string[]): Promise<number> {
  const { data, error } = await supabase.rpc("fn_unfile_transactions", { p_ids: ids, p_rule_keys: ruleKeys });
  if (error) throw error;
  return data as number;
}
