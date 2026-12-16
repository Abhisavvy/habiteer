import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchQuestClaims, claimQuest, fetchInboxClearDays, markInboxClear } from "./api";

const QUEST_CLAIMS_KEY = ["questClaims"];
const INBOX_CLEARS_KEY = ["inboxClearDays"];

export function useQuestClaimsQuery() {
  return useQuery({ queryKey: QUEST_CLAIMS_KEY, queryFn: fetchQuestClaims });
}

export function useClaimQuest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (questId: string) => claimQuest(questId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUEST_CLAIMS_KEY });
      queryClient.invalidateQueries({ queryKey: ["coinBalance"] }); // reward credited to the ledger
    },
  });
}

/** Days the money inbox was seen empty, for "Sort the loot". */
export function useInboxClearDaysQuery() {
  return useQuery({ queryKey: INBOX_CLEARS_KEY, queryFn: fetchInboxClearDays });
}

/** Marks today if the money inbox is empty; call when a money screen sees 0 to sort. */
export function useMarkInboxClear() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: markInboxClear,
    onSuccess: (marked) => {
      if (marked) queryClient.invalidateQueries({ queryKey: INBOX_CLEARS_KEY });
    },
  });
}
