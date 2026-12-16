# Card budget (16 Dec)

Problem: "Credit Card Expenses" is a budget on the Credit Card
category. Card purchases are filed in their real categories (Zomato, Travel…),
so that category holds only two old card bills and some CRED Wallet top-ups,
and the budget shows almost nothing. The user wants it to count every card
purchase, while each purchase keeps its real category.

## Change

A budget can now cover "everything paid on the card" instead of a category.

1. **Schema.** `budgets.instrument text null` ('card'). A budget has a
   category, or instrument 'card', or neither (the overall cap). Constraint:
   not both. Migration 0016, applied as reviewed statements in one
   transaction with constants.sql, rls.sql and rpc.sql, after a backup.
2. **Server.** `fn_budget_spend` takes the instrument too and counts only
   card payments when it is 'card' (same rules: transfers and "not spending"
   out, refunds off, unsorted card payments in). `fn_budget_status` passes it.
   A pledge on a card budget is refused for now: pledges copy a category, and
   carrying the instrument through pledges is its own change.
3. **Budget screen.** The category picker gets "Everything on the card".
   The list shows "On the card" for such a budget.
4. **Money tab.** The card budget shows inside the "On your card" box, as a
   bar against its amount. It stays out of the Total budget card, because
   card purchases already count in their categories' budgets; adding it would
   count them twice.
5. **Data.** The existing "Credit Card Expenses" budget becomes a card budget
   (its amount kept). Card spending in October and November was far above
   what that category held.
6. **Dashboard.** Its budgets table counts card spending for that row.

## Checks

- PGlite SQL test: a card budget counts card debits in any category, skips
  account payments, transfers and ignored ones, takes refunds off, and
  includes unsorted card payments. A pledge on it is refused.
- TS tests: budgetTotals leaves card budgets out; the On-your-card box gets
  the budget's bar.
- tsc, full unit suite, live check of fn_budget_status after the migration,
  web deploy and a look at the Money tab and Budgets.
