import { supabase } from "@/lib/supabase/client";

/**
 * A monthly budget: one category, or `instrument` 'card' (every card payment,
 * whatever its category), or neither (a cap on all spending).
 */
export type Budget = { id: string; name: string; categoryId: string | null; instrument: "card" | null; amountPaise: number };
export type BudgetStatus = Budget & { spentPaise: number };

/** The caller's budgets with this month's spending, computed server-side (fn_budget_status). */
export async function fetchBudgetStatus(monthStart: string): Promise<BudgetStatus[]> {
  const { data, error } = await supabase.rpc("fn_budget_status", { p_month: monthStart });
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    categoryId: (r.category_id as string | null) ?? null,
    instrument: r.instrument === "card" ? "card" : null,
    amountPaise: Number(r.amount_paise),
    spentPaise: Number(r.spent_paise),
  }));
}

export type BudgetInput = { name: string; categoryId: string | null; instrument: "card" | null; amountPaise: number };

export async function createBudget(b: BudgetInput): Promise<void> {
  const { data: u, error: ue } = await supabase.auth.getUser();
  if (ue) throw ue;
  const { error } = await supabase
    .from("budgets")
    .insert({ user_id: u.user!.id, name: b.name, category_id: b.categoryId, instrument: b.instrument, amount_paise: b.amountPaise, period: "month" });
  if (error) throw error;
}

export async function updateBudget(id: string, b: BudgetInput): Promise<void> {
  const { error } = await supabase
    .from("budgets")
    .update({ name: b.name, category_id: b.categoryId, instrument: b.instrument, amount_paise: b.amountPaise })
    .eq("id", id);
  if (error) throw error;
}

export async function deleteBudget(id: string): Promise<void> {
  const { error } = await supabase.from("budgets").delete().eq("id", id);
  if (error) throw error;
}

export type BudgetPledge = {
  id: string;
  budgetId: string | null;
  categoryId: string | null;
  amountPaise: number;
  month: string; // first day
  stakedCoins: number;
  checkpointsBanked: number;
  state: "active" | "kept" | "forfeited";
};

export async function fetchBudgetPledges(): Promise<BudgetPledge[]> {
  const { data, error } = await supabase
    .from("budget_pledges")
    .select("id, budget_id, category_id, amount_paise, month, staked_coins, checkpoints_banked, state")
    .order("month", { ascending: false })
    .limit(24);
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map((r) => ({
    id: r.id as string,
    budgetId: (r.budget_id as string | null) ?? null,
    categoryId: (r.category_id as string | null) ?? null,
    amountPaise: Number(r.amount_paise),
    month: r.month as string,
    stakedCoins: r.staked_coins as number,
    checkpointsBanked: r.checkpoints_banked as number,
    state: r.state as BudgetPledge["state"],
  }));
}

/** Stakes coins on keeping a budget for a month ("YYYY-MM-01"). */
export async function createBudgetPledge(budgetId: string, month: string, stake: number): Promise<{ id: string; balance: number }> {
  const { data, error } = await supabase.rpc("fn_create_budget_pledge", { p_budget_id: budgetId, p_month: month, p_stake: stake });
  if (error) throw error;
  return { id: data.id as string, balance: Number(data.balance) };
}

export type PledgeCheck = {
  state: BudgetPledge["state"];
  banked: number;
  payout: number;
  bonus: number;
  spentPaise: number;
  /** One per weekly checkpoint: null until the day is over. */
  checkpoints: { day: number; onPace: boolean | null }[];
};

/** Banks earned checkpoints and settles a finished month. Safe to call on every view. */
export async function settleBudgetPledge(id: string): Promise<PledgeCheck> {
  const { data, error } = await supabase.rpc("fn_settle_budget_pledge", { p_id: id });
  if (error) throw error;
  const d = data as Record<string, unknown>;
  return {
    state: d.state as PledgeCheck["state"],
    banked: Number(d.banked),
    payout: Number(d.payout ?? 0),
    bonus: Number(d.bonus ?? 0),
    spentPaise: Number(d.spent_paise ?? 0),
    checkpoints: ((d.checkpoints as Record<string, unknown>[]) ?? []).map((c) => ({
      day: Number(c.day),
      onPace: (c.on_pace as boolean | null) ?? null,
    })),
  };
}

export type SavingsGoal = {
  id: string;
  name: string;
  targetPaise: number;
  startsOn: string;
  targetOn: string;
  categoryIds: string[];
};

export async function fetchSavingsGoals(): Promise<SavingsGoal[]> {
  const { data, error } = await supabase
    .from("savings_goals")
    .select("id, name, target_paise, starts_on, target_on, category_ids")
    .is("archived_at", null)
    .order("target_on");
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    targetPaise: Number(r.target_paise),
    startsOn: r.starts_on as string,
    targetOn: r.target_on as string,
    categoryIds: (r.category_ids as string[] | null) ?? [],
  }));
}

export type SavingsInput = Omit<SavingsGoal, "id">;

export async function createSavingsGoal(g: SavingsInput): Promise<string> {
  const { data: u, error: ue } = await supabase.auth.getUser();
  if (ue) throw ue;
  const { data, error } = await supabase
    .from("savings_goals")
    .insert({
      user_id: u.user!.id, name: g.name.trim(), target_paise: g.targetPaise, starts_on: g.startsOn, target_on: g.targetOn,
      category_ids: g.categoryIds,
    })
    .select("id")
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}

export async function updateSavingsGoal(id: string, g: SavingsInput): Promise<void> {
  const { error } = await supabase
    .from("savings_goals")
    .update({ name: g.name.trim(), target_paise: g.targetPaise, starts_on: g.startsOn, target_on: g.targetOn, category_ids: g.categoryIds })
    .eq("id", id);
  if (error) throw error;
}

/** Archived, not deleted: titles it earned stay, and its history stays answerable. */
export async function archiveSavingsGoal(id: string): Promise<void> {
  const { error } = await supabase.from("savings_goals").update({ archived_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

export type SavingsCheck = { savedPaise: number; fromPayments: number; fromContributions: number; titlesGranted: string[] };

/** A goal's progress, recomputed server-side; grants milestone titles it has reached. */
export async function checkSavingsGoal(id: string): Promise<SavingsCheck> {
  const { data, error } = await supabase.rpc("fn_check_savings_goal", { p_id: id });
  if (error) throw error;
  const d = data as Record<string, unknown>;
  return {
    savedPaise: Number(d.saved_paise),
    fromPayments: Number(d.from_payments),
    fromContributions: Number(d.from_contributions),
    titlesGranted: (d.titles_granted as string[]) ?? [],
  };
}

export type Contribution = { id: string; amountPaise: number; on: string; note: string | null };

export async function fetchContributions(goalId: string): Promise<Contribution[]> {
  const { data, error } = await supabase
    .from("savings_contributions")
    .select("id, amount_paise, on, note")
    .eq("goal_id", goalId)
    .order("on", { ascending: false });
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map((r) => ({
    id: r.id as string,
    amountPaise: Number(r.amount_paise),
    on: r.on as string,
    note: (r.note as string | null) ?? null,
  }));
}

export async function addContribution(goalId: string, c: { amountPaise: number; on: string; note: string }): Promise<void> {
  const { data: u, error: ue } = await supabase.auth.getUser();
  if (ue) throw ue;
  const { error } = await supabase
    .from("savings_contributions")
    .insert({ user_id: u.user!.id, goal_id: goalId, amount_paise: c.amountPaise, on: c.on, note: c.note.trim() || null });
  if (error) throw error;
}

export async function deleteContribution(id: string): Promise<void> {
  const { error } = await supabase.from("savings_contributions").delete().eq("id", id);
  if (error) throw error;
}
