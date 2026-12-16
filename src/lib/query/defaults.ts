/**
 * Query defaults for the whole app (review batch 5). Data stays fresh for 30
 * seconds, so opening a screen doesn't refetch what another screen just
 * loaded; saves invalidate what they change anyway. One retry instead of
 * three, so a failed fetch shows its error in seconds, not after ~7.
 */
export const QUERY_DEFAULTS = { staleTime: 30_000, retry: 1 } as const;
