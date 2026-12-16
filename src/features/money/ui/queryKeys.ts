/** Payment lists: what filing, editing, adding or removing a payment changes directly. */
const PAYMENT_KEYS = new Set(["moneyInbox", "moneyInboxCount", "moneySince", "moneyRange", "moneyTxn", "moneyHistory"]);

/**
 * True for every query a payment change can make stale. That is the payment
 * lists, plus every money-goal query ("moneyGoal…"): the server's budget,
 * pledge and savings figures sum sorted payments, so a sort changes them too.
 * Categories, budget definitions and known balances don't change with payments.
 */
export function isPaymentQuery(queryKey: readonly unknown[]): boolean {
  const head = String(queryKey[0]);
  return PAYMENT_KEYS.has(head) || head.startsWith("moneyGoal");
}
