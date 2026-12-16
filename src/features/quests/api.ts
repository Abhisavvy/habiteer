import { supabase } from "@/lib/supabase/client";

export type QuestClaim = { questId: string; week: string; reward: number };

/** The caller's quest-claim history (RLS-scoped to own rows). */
export async function fetchQuestClaims(): Promise<QuestClaim[]> {
  const { data, error } = await supabase.from("quest_claims").select("quest_id, week, reward");
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map((r) => ({
    questId: r.quest_id as string,
    week: r.week as string,
    reward: r.reward as number,
  }));
}

/** Claim a completed quest for its coin reward. Server-validated + idempotent per week. */
export async function claimQuest(questId: string): Promise<{ reward: number; balance: number; week: string }> {
  const { data, error } = await supabase.rpc("fn_claim_quest", { p_quest_id: questId });
  if (error) throw error;
  return { reward: data.reward as number, balance: data.balance as number, week: data.week as string };
}

/** Days the money inbox was seen empty (money_inbox_clears), newest first. Feeds "Sort the loot". */
export async function fetchInboxClearDays(): Promise<string[]> {
  const { data, error } = await supabase.from("money_inbox_clears").select("day").order("day", { ascending: false }).limit(60);
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map((r) => r.day as string);
}

/** Records today as a clear day if the money inbox is empty right now (server-checked). */
export async function markInboxClear(): Promise<boolean> {
  const { data, error } = await supabase.rpc("fn_mark_inbox_clear");
  if (error) throw error;
  return data === true;
}
