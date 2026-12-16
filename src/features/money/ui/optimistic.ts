/** The cached inbox without the payment just filed, so the next one shows at once. Untouched if the inbox hasn't loaded. */
export function withoutPayment<T extends { id: string }>(rows: T[] | undefined, id: string): T[] | undefined {
  return rows?.filter((r) => r.id !== id);
}

/** The cached "to sort" count after filing one payment: one fewer, never below zero. */
export function countAfterFiling(n: number | undefined): number | undefined {
  return n === undefined ? undefined : Math.max(0, n - 1);
}
