# Spending and money in by share (16 Dec)

Goal: see each category's share of the month, not only rupees. Owner's ask:
"a change in view, from category to percentage, in the same card itself", with
separate spend and earn overview screens if they fit.

## What changes

1. **Money tab, "By category" card:** a ₹ | % switch in its header.
   - In % view, each row shows its share of the month's spending, with a bar
     that length, in the category's colour.
   - Unsorted spending is a row too, so the shares add up to 100%.
   - Budgets stay in the ₹ view.
   - The header links to the spend overview.
2. **Spend overview** (`/money/spend`):
   - the month switcher and the month's total;
   - one bar split by category share;
   - every spending category with ₹, %, and its payment count;
   - a tap on a category opens All payments filtered to it.
3. **Earn overview** (`/money/earn`): the same for money in: salary, cashback,
   other money in and unsorted.
   - Refunds are listed apart, since they come off spending, not income.
   - Transfers between own accounts are left out, as on the Money tab.
   - The "Money in" card links here.
4. **One switch.** ₹ or % is remembered across the card and both screens, for
   the session.

## Rules

- Shares are rounded so they add up to exactly 100% (largest remainder). A
  share under 1% that isn't zero shows "<1%".
- A category whose refunds outweigh its spending counts as 0.
- Shares come from the same numbers as the ₹ view (`monthSummary`,
  `receivedByCategory`), so the two views always agree.

## Files

- `src/features/money/ui/shares.ts` + tests (pure): shares, labels, earn rows.
- `src/features/money/ui/viewStore.ts`: the ₹/% choice (zustand).
- `components/UnitToggle.tsx`, `components/ShareBar.tsx`.
- `app/money/spend.tsx`, `app/money/earn.tsx`, `app/(tabs)/money.tsx`.

## Checks

Unit tests first (shares sum to 100, the rounding, <1%, negatives, empty
month). Then tsc, the unit suite, and a look at both screens on the web.
