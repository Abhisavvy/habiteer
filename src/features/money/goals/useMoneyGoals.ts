import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addContribution, archiveSavingsGoal, checkSavingsGoal, createBudget, createBudgetPledge, createSavingsGoal, deleteBudget,
  deleteContribution, fetchBudgetPledges, fetchBudgetStatus, fetchContributions, fetchSavingsGoals, settleBudgetPledge,
  updateBudget, updateSavingsGoal, type BudgetInput, type SavingsInput,
} from "./api";

/** Every goal query key starts with "moneyGoal", so one invalidation refreshes them all. */
const K = {
  budgets: ["moneyGoalBudgets"],
  pledges: ["moneyGoalPledges"],
  pledgeCheck: ["moneyGoalPledgeCheck"],
  savings: ["moneyGoalSavings"],
  savingsCheck: ["moneyGoalSavingsCheck"],
  contributions: ["moneyGoalContributions"],
};

function useInvalidateGoals() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("moneyGoal") });
    qc.invalidateQueries({ queryKey: ["coinBalance"] });
    qc.invalidateQueries({ queryKey: ["profile", "titleGrants"] });
    qc.invalidateQueries({ queryKey: ["moneyBudgets"] }); // the Money tab's budget bars
  };
}

export const useBudgetStatusQuery = (monthStart: string) =>
  useQuery({ queryKey: [...K.budgets, monthStart], queryFn: () => fetchBudgetStatus(monthStart) });
export const useBudgetPledgesQuery = () => useQuery({ queryKey: K.pledges, queryFn: fetchBudgetPledges });
export const useSavingsGoalsQuery = () => useQuery({ queryKey: K.savings, queryFn: fetchSavingsGoals });
export const useContributionsQuery = (goalId: string) =>
  useQuery({ queryKey: [...K.contributions, goalId], queryFn: () => fetchContributions(goalId), enabled: goalId.length > 0 });

/** Settles each active pledge on view (lazy, idempotent), like the league rollover. */
export function usePledgeChecks(ids: string[]) {
  return useQueries({
    queries: ids.map((id) => ({ queryKey: [...K.pledgeCheck, id], queryFn: () => settleBudgetPledge(id) })),
  });
}

/** Recomputes each savings goal's progress (and grants milestone titles) on view. */
export function useSavingsChecks(ids: string[]) {
  return useQueries({
    queries: ids.map((id) => ({ queryKey: [...K.savingsCheck, id], queryFn: () => checkSavingsGoal(id) })),
  });
}

export function useSaveBudget() {
  const invalidate = useInvalidateGoals();
  return useMutation({
    mutationFn: ({ id, b }: { id?: string; b: BudgetInput }) => (id ? updateBudget(id, b) : createBudget(b)),
    onSuccess: invalidate,
  });
}

export function useDeleteBudget() {
  const invalidate = useInvalidateGoals();
  return useMutation({ mutationFn: deleteBudget, onSuccess: invalidate });
}

export function useCreateBudgetPledge() {
  const invalidate = useInvalidateGoals();
  return useMutation({
    mutationFn: ({ budgetId, month, stake }: { budgetId: string; month: string; stake: number }) => createBudgetPledge(budgetId, month, stake),
    onSuccess: invalidate,
  });
}

export function useSaveSavingsGoal() {
  const invalidate = useInvalidateGoals();
  return useMutation({
    mutationFn: async ({ id, g }: { id?: string; g: SavingsInput }) => {
      if (id) {
        await updateSavingsGoal(id, g);
        return id;
      }
      return createSavingsGoal(g);
    },
    onSuccess: invalidate,
  });
}

export function useArchiveSavingsGoal() {
  const invalidate = useInvalidateGoals();
  return useMutation({ mutationFn: archiveSavingsGoal, onSuccess: invalidate });
}

export function useAddContribution() {
  const invalidate = useInvalidateGoals();
  return useMutation({
    mutationFn: ({ goalId, c }: { goalId: string; c: { amountPaise: number; on: string; note: string } }) => addContribution(goalId, c),
    onSuccess: invalidate,
  });
}

export function useDeleteContribution() {
  const invalidate = useInvalidateGoals();
  return useMutation({ mutationFn: deleteContribution, onSuccess: invalidate });
}
