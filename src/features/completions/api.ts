import { supabase } from "@/lib/supabase/client";
import { today } from "@/features/trackables/today";
import { completionsWindowStart, fetchAllPages } from "./paging";

export type Completion = {
  id: string;
  trackableId: string;
  completedOn: string;
  xpEarned: number;
  coinsEarned: number;
  streakAfter: number;
  /** Freeze tokens spent/granted BY this completion (not the account's running balance) — see `freeze_tokens` in rpc.sql. */
  freezeSpent: number;
  freezeGranted: number;
};

/** A day (or week/month start) a freeze token bridged, recorded by fn_complete_trackable. */
export type FreezeBridge = { trackableId: string; bridgedOn: string };

/** Coins, XP and freeze tokens, summed on the server (fn_wallet). */
export type Wallet = { coins: number; totalXp: number; freezeTokens: number };

export type CompleteResult = {
  xp: number;
  coins: number;
  streakAfter: number;
  level: { level: number; intoLevel: number; need: number };
  freezeTokens: number;
};

function mapCompletionRow(row: Record<string, unknown>): Completion {
  return {
    id: row.id as string,
    trackableId: row.trackable_id as string,
    completedOn: row.completed_on as string,
    xpEarned: row.xp_earned as number,
    coinsEarned: row.coins_earned as number,
    streakAfter: row.streak_after as number,
    freezeSpent: (row.freeze_spent as number) ?? 0,
    freezeGranted: (row.freeze_granted as number) ?? 0,
  };
}

function mapCompleteResult(data: Record<string, any>): CompleteResult {
  return {
    xp: data.xp,
    coins: data.coins,
    streakAfter: data.streak_after ?? 0,
    level: { level: data.level.level, intoLevel: data.level.into_level, need: data.level.need },
    freezeTokens: data.freeze_tokens,
  };
}

const COMPLETION_COLUMNS = "id, trackable_id, completed_on, xp_earned, coins_earned, streak_after, freeze_spent, freeze_granted";

/** Completions in the window (COMPLETIONS_WINDOW_DAYS), newest first, every page of them. */
export async function fetchCompletions(): Promise<Completion[]> {
  const since = completionsWindowStart(today());
  const rows = await fetchAllPages(async (from, to) => {
    const { data, error } = await supabase
      .from("completions")
      .select(COMPLETION_COLUMNS)
      .gte("completed_on", since)
      .order("completed_on", { ascending: false })
      .order("id")
      .range(from, to);
    if (error) throw error;
    return data;
  });
  return rows.map(mapCompletionRow);
}

/** Freeze bridges in the same window, so streaks count bridged days as done. */
export async function fetchFreezeBridges(): Promise<FreezeBridge[]> {
  const since = completionsWindowStart(today());
  const rows = await fetchAllPages(async (from, to) => {
    const { data, error } = await supabase
      .from("freeze_bridges")
      .select("trackable_id, bridged_on")
      .gte("bridged_on", since)
      .order("bridged_on", { ascending: false })
      .order("trackable_id")
      .range(from, to);
    if (error) throw error;
    return data;
  });
  return rows.map((r) => ({ trackableId: r.trackable_id as string, bridgedOn: r.bridged_on as string }));
}

/** One round trip for the balance, the XP total and freeze tokens. Summing ledger rows on the phone stopped at 1,000 rows. */
export async function fetchWallet(): Promise<Wallet> {
  const { data, error } = await supabase.rpc("fn_wallet");
  if (error) throw error;
  return { coins: Number(data.coins), totalXp: Number(data.total_xp), freezeTokens: Number(data.freeze_tokens) };
}

export async function completeTrackable(id: string): Promise<CompleteResult> {
  const { data, error } = await supabase.rpc("fn_complete_trackable", { p_id: id });
  if (error) throw error;
  return mapCompleteResult(data);
}

export async function undoCompletion(id: string): Promise<CompleteResult> {
  const { data, error } = await supabase.rpc("fn_undo_completion", { p_id: id });
  if (error) throw error;
  return mapCompleteResult(data);
}


