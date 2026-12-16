# PLAN — Money you can read: tabs, payment detail, editing, insights

Status: GO given 2026-12-16 for all three steps.

## 1. Problem

Sorting is the only thing the Money screen does today.
A payment shows a date but no time, so you can't tell where it came from.
You can't fix a payment, add a cash one, or see where the money goes.
The leaderboard takes a footer slot you don't use, while Money and Recipes hide behind cards on Today.

Success metrics:
- You can tell what a payment was in under 10 seconds from its detail screen.
- You open the Money tab at least 4 days a week.
- The inbox is under 50 within a week of this shipping.

## 2. Footer

- Today | Money | + | Recipes | Groups (owner's call, 16 Dec).
- Board leaves the footer. The screen stays reachable from Profile, so no league code or data is deleted.
- Rewards leaves the footer and becomes a card on Today, with its own "Add reward" button.
- Weekly quests were linked from Board. That link moves to Today.
- The center + follows the tab: on Money it adds a cash payment, on Recipes it adds a pantry item.

## 3. Payment detail (tap any payment, including the one on the sort card)

- The amount, then the date and time: "Tue 16 Dec, 9:43 pm". The time is when the bank's alert arrived, usually within a minute of the payment. Statement rows show the date only.
- The payee: name first, then the UPI ID.
- Where it was paid from: "Card ending 8765 (UPI)" or "Account ending 4321".
- Where it came from: email alert, SMS, bank statement, or added by you.
- The bank's alert text, kept for 30 days after it arrives. That is the best clue for an unknown payee.
- History with this payee: "12 payments, ₹3,400 in total, last on 2 Dec".
- The sort card shows the time and the "paid from" line, and opens this screen on tap.

## 4. Editing

- Change the category of any payment, sorted or not. "Always" moves the payee's rule too.
- Add a note.
- Mark it as a transfer, or as "not spending" for a refund or a duplicate. Both can be undone.
- Add a cash payment: amount, date, payee, category, note. You can edit and delete those fully.
- Bank-captured amounts and dates are not editable. The bank is the source of truth; a note or "not spending" covers the rest.
- Server: new security-definer functions for note, ignore and restore, and manual add, edit and delete. They check the owner like the sorting functions do. The transactions table stays read-only for the app.

## 5. Money tab (the dashboard)

Everything here works before sorting, because most of it doesn't need categories.

1. A month switcher: ‹ Dec 2026 ›.
2. Spent and received this month, and spent against last month up to the same day ("18% more than by 16 Nov").
3. One bar per day for the month. Tap a bar to see that day's payments.
4. Top payees by amount, grouped by identity, so all forms of one shop count as one.
5. By category, against your budgets. An "Unsorted ₹X" row opens the sort screen.
6. Big payments: everything over ₹2,000 this month.
7. All payments: search by payee, filter by category, card or account, and source. Tap one to open its detail.

Spending excludes transfers and "not spending". Refunds net out. Credits show separately.

## 6. Build order

Each step ships on its own.
1. Footer, the moved links, payment detail, the time on the sort card.
2. Editing and cash payments.
3. The dashboard and the all-payments list.

Tests first for every pure function: insights maths, month windows, time formatting, payee history. SQL functions get PGlite tests against the real SQL, like the sorting functions.

## 7. Trade-offs

- Payment time comes from the alert, not the bank's ledger. It is close but not exact, and statement rows have no time.
- Insights are computed on the phone from one month of payments (about 200). That keeps the server simple. Year-long trends would need SQL views later.
- Charts are plain views on top of the existing SVG library. No new native modules, so no rebuild risk, but nothing fancy.
- Hiding Board removes the league from daily view. It can come back when there is a reason to compete.

## 8. Not in this plan

- The shared household view for the second person (needs its own plan).
- Savings goals and the goal loop (next plan).
- Editing bank amounts.
