# PLAN — Money P1b: sort the loot, and prove nothing is missed

Status: GO given 2026-12-16. Card budgets from the old sheet count as spending.
P1a fills the database with payments. Nothing in the app shows them yet. P1b is the screen that makes them useful, plus the check that the capture is complete.

## 1. Problem

Payments arrive on their own now, but each one lands in an inbox with no category.
Sorting must take one tap per new payee, and zero taps after that.
You also asked for proof that no payment is missed, so P1b checks the capture against the bank statement.

Success metrics:
- After two weeks, 80% of new payments are filed by a rule, with no tap.
- The inbox is empty at least 5 days a week.
- Every statement line in a month is matched to a stored payment, or listed as missed.

## 2. How it plays

1. A **Money** card on Today shows "6 to sort" when the inbox has payments.
2. The sort screen shows one payment at a time: amount, payee, date, and the 4 categories you use most.
3. One tap files it. A toggle under the categories, on by default, says "Always file *this payee* here". It creates the payee rule, and files every other inbox payment from that payee at once.
4. A swipe or a button marks a payment as a **transfer**: money between you two, a card bill, or an investment. Transfers never count as spending.
5. When the inbox hits zero, the screen shows this week's spend against your budgets, one bar per category.

## 3. Game hooks

- **Sort the loot** is a daily micro-quest. Emptying the inbox completes it. It reuses the weekly quest system and stays inside the 120-coins-a-week quest budget.
- Rules are the long-term reward: the screen shows "Rules filed 12 for you this week". Building good rules makes the chore shrink, which is the real loop.
- No coins per payment sorted. Paying per tap would reward splitting work and make people keep payments unsorted to farm them.

## 4. Completeness check (statement reconciliation)

- An import of the HDFC savings statement (NetBanking "Delimited" or Excel) and the credit-card statement (PDF).
- Each statement line is matched to a stored payment by UPI reference first, then by amount, date ±1 day and last four digits.
- Unmatched lines are listed as "missed by alerts" and can be added in one tap as `source = statement`.
- The first run is a one-off script for Sept to Dec 2026. A monthly in-app import comes later, if the misses are worth it.

## 5. Server

- `fn_file_transaction(p_id, p_category_id, p_remember)`: checks ownership, files the payment, and with p_remember upserts the payee rule and files the rest of the inbox for that payee. It returns the count filed.
- `fn_mark_transfer(p_id, p_remember)`: the same, for transfers.
- Both are security definer and check `auth.uid()` explicitly. The transactions table stays SELECT-only for clients.
- Seed categories from the old sheet's 19 (the import already maps them).

## 6. Not in P1b

- Household sharing. It needs the two-member group lock first, so it gets its own plan (P1c), because a leaked invite code must never expose spending.
- The second person's forwarders. Their phone and Gmail need their own account and HDFC email alerts first.

## 7. Needed from the owner

1. GO.
2. Your HDFC savings statement for 16 Sep to today, as Delimited or Excel, for the first reconciliation.
3. Decisions on the two card budgets from the sheet ("Credit Due to Pay", "Credit Card Expenses"): spending or transfer.
