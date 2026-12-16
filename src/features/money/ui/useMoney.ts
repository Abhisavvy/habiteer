import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createCategory, fetchBudgets, fetchCategories, fetchInbox, fetchInboxCount, fetchSince,
  fileTransaction, markTransfer, unfileTransactions,
} from "./api";

const KEYS = { inbox: ["moneyInbox"], count: ["moneyInboxCount"], since: ["moneySince"], cats: ["moneyCategories"], budgets: ["moneyBudgets"] };

/** Everything that changes when a payment is filed or unfiled. */
function useInvalidateMoney() {
  const qc = useQueryClient();
  return () => {
    for (const k of [KEYS.inbox, KEYS.count, KEYS.since]) qc.invalidateQueries({ queryKey: k });
  };
}

export const useInboxQuery = () => useQuery({ queryKey: KEYS.inbox, queryFn: fetchInbox });
export const useInboxCountQuery = () => useQuery({ queryKey: KEYS.count, queryFn: fetchInboxCount });
export const useSinceQuery = (since: string) => useQuery({ queryKey: [...KEYS.since, since], queryFn: () => fetchSince(since) });
export const useCategoriesQuery = () => useQuery({ queryKey: KEYS.cats, queryFn: fetchCategories });
export const useBudgetsQuery = () => useQuery({ queryKey: KEYS.budgets, queryFn: fetchBudgets });

export function useCreateCategory() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (name: string) => createCategory(name), onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.cats }) });
}

export function useFileTransaction() {
  const invalidate = useInvalidateMoney();
  return useMutation({
    mutationFn: ({ id, categoryId, remember }: { id: string; categoryId: string; remember: boolean }) => fileTransaction(id, categoryId, remember),
    onSuccess: invalidate,
  });
}

export function useMarkTransfer() {
  const invalidate = useInvalidateMoney();
  return useMutation({ mutationFn: ({ id, remember }: { id: string; remember: boolean }) => markTransfer(id, remember), onSuccess: invalidate });
}

export function useUnfile() {
  const invalidate = useInvalidateMoney();
  return useMutation({
    mutationFn: ({ ids, ruleKeys }: { ids: string[]; ruleKeys: string[] }) => unfileTransactions(ids, ruleKeys),
    onSuccess: invalidate,
  });
}
