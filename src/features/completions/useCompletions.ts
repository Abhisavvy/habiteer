import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchCompletions, fetchFreezeBridges, fetchWallet, completeTrackable, undoCompletion, type Wallet } from "./api";
import { overallProgress } from "./derived";

const COMPLETIONS_KEY = ["completions"];
const BRIDGES_KEY = ["freezeBridges"];
/** The wallet keeps the "coinBalance" key, so every existing coin invalidation refreshes it. */
const WALLET_KEY = ["coinBalance"];
const TRACKABLES_KEY = ["trackables"];

export function useCompletionsQuery() {
  return useQuery({ queryKey: COMPLETIONS_KEY, queryFn: fetchCompletions });
}

/** Freeze bridges, for streaks that count bridged days as done. */
export function useFreezeBridgesQuery() {
  return useQuery({ queryKey: BRIDGES_KEY, queryFn: fetchFreezeBridges });
}

const wallet = <T,>(select: (w: Wallet) => T) => ({ queryKey: WALLET_KEY, queryFn: fetchWallet, select });

/** Coin balance, from the server's wallet sum. */
export function useCoinBalanceQuery() {
  return useQuery(wallet((w) => w.coins));
}

/** Freeze tokens, from the same wallet call. */
export function useFreezeBalanceQuery() {
  return useQuery(wallet((w) => w.freezeTokens));
}

/** Level and XP from the server's XP total. `data` is undefined until the wallet loads. */
export function useLevelQuery() {
  return useQuery(wallet((w) => overallProgress(w.totalXp)));
}

function useInvalidateAfterCompletion() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: COMPLETIONS_KEY });
    queryClient.invalidateQueries({ queryKey: BRIDGES_KEY });
    queryClient.invalidateQueries({ queryKey: WALLET_KEY });
    queryClient.invalidateQueries({ queryKey: TRACKABLES_KEY }); // tasks archive/un-archive
  };
}

export function useCompleteTrackable() {
  const invalidate = useInvalidateAfterCompletion();
  return useMutation({
    mutationFn: (id: string) => completeTrackable(id),
    onSuccess: invalidate,
  });
}

export function useUndoCompletion() {
  const invalidate = useInvalidateAfterCompletion();
  return useMutation({
    mutationFn: (id: string) => undoCompletion(id),
    onSuccess: invalidate,
  });
}
