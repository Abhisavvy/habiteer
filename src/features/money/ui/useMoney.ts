import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addManual, createCategory, deleteManual, fetchBudgets, fetchCategories, fetchInbox, fetchInboxCount, fetchPayeeHistory,
  fetchKnownBalances, fetchRange, fetchSince, fetchTransaction, fileTransaction, ignoreTransaction, markTransfer, saveKnownBalance, setNote,
  unfileTransactions, updateManual, type ManualInput,
} from "./api";

const KEYS = {
  inbox: ["moneyInbox"], count: ["moneyInboxCount"], since: ["moneySince"], cats: ["moneyCategories"], budgets: ["moneyBudgets"],
  range: ["moneyRange"], txn: ["moneyTxn"], history: ["moneyHistory"], balances: ["moneyBalances"],
};
/** Queries a payment change can affect. Categories and budgets do not change with payments. */
const PAYMENT_KEYS = new Set(["moneyInbox", "moneyInboxCount", "moneySince", "moneyRange", "moneyTxn", "moneyHistory"]);

/** Everything that changes when a payment is filed, edited, added or removed. */
function useInvalidateMoney() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ predicate: (q) => PAYMENT_KEYS.has(String(q.queryKey[0])) });
}

export const useInboxQuery = () => useQuery({ queryKey: KEYS.inbox, queryFn: fetchInbox });
export const useInboxCountQuery = () => useQuery({ queryKey: KEYS.count, queryFn: fetchInboxCount });
export const useSinceQuery = (since: string) => useQuery({ queryKey: [...KEYS.since, since], queryFn: () => fetchSince(since) });
export const useCategoriesQuery = () => useQuery({ queryKey: KEYS.cats, queryFn: fetchCategories });
export const useBudgetsQuery = () => useQuery({ queryKey: KEYS.budgets, queryFn: fetchBudgets });
export const useRangeQuery = (from: string, to: string) =>
  useQuery({ queryKey: [...KEYS.range, from, to], queryFn: () => fetchRange(from, to) });
export const useTransactionQuery = (id: string) =>
  useQuery({ queryKey: [...KEYS.txn, id], queryFn: () => fetchTransaction(id), enabled: id.length > 0 });
export const usePayeeHistoryQuery = (id: string) =>
  useQuery({ queryKey: [...KEYS.history, id], queryFn: () => fetchPayeeHistory(id) });

export function useSetNote() {
  const invalidate = useInvalidateMoney();
  return useMutation({ mutationFn: ({ id, note }: { id: string; note: string }) => setNote(id, note), onSuccess: invalidate });
}

export function useIgnoreTransaction() {
  const invalidate = useInvalidateMoney();
  return useMutation({ mutationFn: (id: string) => ignoreTransaction(id), onSuccess: invalidate });
}

export function useAddManual() {
  const invalidate = useInvalidateMoney();
  return useMutation({ mutationFn: (m: ManualInput) => addManual(m), onSuccess: invalidate });
}

export function useUpdateManual() {
  const invalidate = useInvalidateMoney();
  return useMutation({ mutationFn: ({ id, m }: { id: string; m: ManualInput }) => updateManual(id, m), onSuccess: invalidate });
}

export function useDeleteManual() {
  const invalidate = useInvalidateMoney();
  return useMutation({ mutationFn: (id: string) => deleteManual(id), onSuccess: invalidate });
}

export function useCreateCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: string | { name: string; kind: "expense" | "saving" | "income" }) =>
      typeof v === "string" ? createCategory(v) : createCategory(v.name, v.kind),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.cats }),
  });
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

/** Known bank balances, latest first (PLAN-balance.md). */
export const useKnownBalancesQuery = () => useQuery({ queryKey: KEYS.balances, queryFn: fetchKnownBalances });

/** Saves the balance the bank app shows now. */
export function useSaveKnownBalance() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: saveKnownBalance, onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.balances }) });
}
