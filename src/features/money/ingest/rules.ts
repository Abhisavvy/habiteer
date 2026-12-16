/**
 * Payee rules by direction (PLAN-income.md).
 *
 * A rule files payments both ways ('any': a credit there is a refund) or only
 * money coming in ('credit': income such as a salary, or a friend paying you
 * back). One payee can hold both, so "Money back" when they pay you never
 * fights "Food" when you pay them.
 */

/** Which payments a rule files. */
export type RuleScope = "any" | "credit";

/** One stored rule on one identity key. */
export type PayeeRule = { matchKey: string; categoryId: string | null; isTransfer: boolean; appliesTo: RuleScope };

/** What a matched rule does to a payment. */
export type RuleHit = { categoryId: string | null; isTransfer: boolean };

/**
 * Picks the rule that files a payment with identity `keys` (most specific
 * first). A credit takes its payee's credit rules first, then the 'any' rules;
 * a debit takes only 'any' rules. Within a scope the most specific key wins.
 */
export function pickRule(rules: PayeeRule[], keys: string[], direction: "debit" | "credit"): RuleHit | null {
  const scopes: RuleScope[] = direction === "credit" ? ["credit", "any"] : ["any"];
  for (const scope of scopes) {
    for (const k of keys) {
      const r = rules.find((x) => x.matchKey === k && x.appliesTo === scope);
      if (r) return { categoryId: r.categoryId, isTransfer: r.isTransfer };
    }
  }
  return null;
}
