# Plan — Income category for money coming in

## Problem
Money coming in has nowhere to go. A salary, interest, cashback or a friend paying you back can only be filed under a spending category (where it counts as a refund) or left in the inbox. The dashboard shows one "received" number with no breakdown.

## Outcome
- Credits file into income categories, such as Salary or Interest, and count as received.
- A payee can have one rule for money in and another for money out, so filing a friend's repayment never breaks the rule for paying them.
- The Money tab shows where money came from.

## Rules model
- `categories.kind` gains `income`. Only credits can use it. The server rejects a debit filed or entered into an income category.
- `payee_rules` gains `applies_to`: `any` (today's rules) or `credit`. The unique key becomes (user, match_key, applies_to).
- The scope follows the payment's direction, not the category:
  - Remembering a credit writes `credit` rules, whether it goes into income, into spending as a refund, or out as a transfer. Its bulk filing touches only credits.
  - Remembering a debit writes `any` rules. Its bulk filing skips inbox credits that a credit rule already claims.
  - So filing a friend's repayment never moves the rule for paying them, and the reverse.
- Picking a rule:
  - For a credit, the credit rules come first, most specific key first, then the `any` rules.
  - For a debit, only the `any` rules count.
- Undo: `rules_created` lists a credit rule's key as `credit|<key>`, and undo gets the list back unchanged. So undo deletes only what that filing made, even from an older app build.
- Known limit: cashback and a refund from the same payee share that payee's credit rule. Re-file one by hand if they differ.
- One pure `pickRule()` does the picking. The ingest handler, the replay, the rekey and the statement scripts all use it. The Deno adapter only fetches rows.

## App
- **Sort card on a credit:** income categories are the big buttons. Salary, Interest, Cashback and Money back show as one-tap suggestions until they exist. A new category typed on a credit becomes an income category. Spending categories stay under More, as refunds.
- **Sort card on a debit:** no income categories.
- **Payment detail and cash entry:** the chips follow the same direction rules. Switching a cash entry to a debit clears an income pick.
- **Money tab:** a "Money in" list shows each income category for the month, plus refunds and unsorted credits.

## Tests first
- **SQL (PGlite harness):**
  - the kind check;
  - filing a debit into income fails;
  - an income filing writes credit rules and bulk-files only credits;
  - an existing `any` rule survives;
  - a spending filing skips claimed credits;
  - undo deletes only its own scope;
  - the cash-entry check;
  - the budget still ignores income.
- **TS:**
  - `pickRule`;
  - the handler with a credit rule;
  - `rekeyRows` and `missedRow` by direction;
  - `classify` and `receivedByCategory`;
  - `sortChoices` (top, rest and suggestions by direction).

## Rollout
1. Migration 0014: add `applies_to` and swap the unique key. Reviewed and run in one transaction, then `db:apply-sql`. Never `db:push`.
2. Redeploy `ingest` the same minute.
3. Build a new APK. Until he installs it, the old app's chips can offer income on a debit, and the server refuses it with a clear message.
