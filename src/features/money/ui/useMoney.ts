import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addManual, createCategory, deleteManual, fetchBudgets, fetchCategories, fetchInbox, fetchInboxCount, fetchPayeeHistory,
  fetchKnownBalances, fetchRange, fetchSince, fetchTransaction, fileTransaction, ignoreTransaction, markTransfer, saveKnownBalance, setNote,
  unfileTransactions, updateManual, type InboxTxn, type ManualInput,
} from "./api";
import { isPaymentQuery } from "./queryKeys";
import { countAfterFiling, withoutPayment } from "./optimistic";

const KEYS = {
  inbox: ["moneyInbox"], count: ["moneyInboxCount"], since: ["moneySince"], cats: ["moneyCategories"], budgets: ["moneyBudgets"],
  range: ["moneyRange"], txn: ["moneyTxn"], history: ["moneyHistory"], balances: ["moneyBalances"],
};
/**
 * Everything that changes when a payment is filed, edited, added or removed,
 * budget and goal figures included. Fired, not awaited: a save no longer
 * waits for every payment list to reload before it finishes (review batch 5).
 */
function useInvalidateMoney() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ predicate: (q) => isPaymentQuery(q.queryKey) });
  };
}

/** Takes a filed payment out of the cached inbox at once, so Sort shows the next card without waiting for the server. */
function useDropFromInbox() {
  const qc = useQueryClient();
  return (id: string) => {
    qc.setQueryData(KEYS.inbox, (rows: InboxTxn[] | undefined) => withoutPayment(rows, id));
    qc.setQueryData(KEYS.count, (n: number | undefined) => countAfterFiling(n));
  };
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
  const qc = useQueryClient();
  const invalidate = useInvalidateMoney();
  return useMutation({
    mutationFn: (id: string) => deleteManual(id),
    // Forget the deleted row first: refetching it was what hung the screen for ~7 seconds.
    onSuccess: (_res, id) => {
      qc.removeQueries({ queryKey: [...KEYS.txn, id] });
      qc.removeQueries({ queryKey: [...KEYS.history, id] });
      invalidate();
    },
  });
}

export function useCreateCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: string | { name: string; kind: "expense" | "saving" | "income" }) =>
      typeof v === "string" ? createCategory(v) : createCategory(v.name, v.kind),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEYS.cats });
    },
  });
}

export function useFileTransaction() {
  const invalidate = useInvalidateMoney();
  const drop = useDropFromInbox();
  return useMutation({
    mutationFn: ({ id, categoryId, remember }: { id: string; categoryId: string; remember: boolean }) => fileTransaction(id, categoryId, remember),
    onMutate: ({ id }) => drop(id),
    onSuccess: invalidate,
    onError: invalidate, // put it back
  });
}

export function useMarkTransfer() {
  const invalidate = useInvalidateMoney();
  const drop = useDropFromInbox();
  return useMutation({
    mutationFn: ({ id, remember }: { id: string; remember: boolean }) => markTransfer(id, remember),
    onMutate: ({ id }) => drop(id),
    onSuccess: invalidate,
    onError: invalidate, // put it back
  });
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
  return useMutation({ mutationFn: saveKnownBalance, onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEYS.balances });
    } });
}
