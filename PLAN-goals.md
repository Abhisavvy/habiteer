# PLAN — Goals that join money and habits

Status: GO given 2026-12-16 for all four steps. "Sort the loot" pays 20 coins; coin_rush drops from 50 to 30 (owner's call).

## 1. Problem

Habiteer pays you for doing things. Money shows what you spent. Nothing connects either one to a target you care about.
Budgets from the old sheet exist, but nothing warns you mid-month, and staying under pays nothing.
A long-term savings target, like a trip or an emergency fund, has no home at all.
Health and chores already have habits and staked pledges. Money has neither.

Success metrics:
- At least 2 budget months kept out of the first 3.
- Every savings goal shows progress in at least 3 of its first 4 months.
- The Money tab is opened 4 or more days a week.

## 2. Goal types

1. **Budget (short term, monthly).** "Food under ₹8,000 in January", or a cap on all spending. The bar shows spent against time gone: 40% spent with 50% of the month gone is on track.
2. **Savings (long term).** "₹1,00,000 for the trip by June 2027". Progress counts payments filed into a saving category tagged to the goal, plus cash or one-off amounts you add. It shows what you need per month to make it.
3. **Habit pledges (already built).** Health and chores keep using them. They appear in the same goals list.

## 3. How it plays

- A **Goals** card on Today: "3 on track, 1 at risk". Tap it for the list.
- Budgets also show on the Money tab, inside "By category".
- When a budget passes 80% and 100%, the Money tab and the Goals card turn amber, then red. There is no push notification, because the app has no server-side scheduler.
- When you set a savings goal, you pick which saving categories feed it (SIP, FD, "Trip fund").

## 4. Game hooks

- **Budget pledge.** It works like a habit pledge: stake coins on keeping a budget this month.
  - Each week you stay under the weekly pace banks a quarter of the stake back.
  - Keeping the whole month pays the stake plus a 50% bonus.
  - The bonus only ever comes from your own stake. That keeps the economy sealed, as with habit pledges.
- **Savings milestones** at 25%, 50%, 75% and 100% unlock titles. They pay no coins, because savings already reward themselves.
- **"Sort the loot"** (still your call): a weekly quest for an empty inbox on 4 days. My suggestion is to cut coin_rush from 50 to 30 coins and give this quest 20, keeping the 120-coin weekly budget.

## 5. Honesty and cheating

- You can re-sort a payment or mark it "not spending", so a budget pledge runs on trust.
- To limit it:
  - pledges are capped at 200 coins;
  - the bonus is 50% of your own stake;
  - "not spending" changes made after a checkpoint has paid don't change that checkpoint.
- Nothing stops a determined cheat. That's acceptable for a personal app; it would not be for a shared league.

## 6. Server

- New table `money_goals`:
  - kind (budget or saving), name, category (null means all spending), amount, month or target date;
  - stake, checkpoints banked and state, using the same idempotent pattern as `goals`;
  - a list of the saving categories that feed it.
- Budget progress is computed in SQL from `transactions`, by the same rules as the app's insights. The checkpoint and settle functions are security definer and lazy: they run when you open the app, as the league does. There is no cron.
- Savings contributions: payments in the goal's saving categories, plus rows of a new manual-contribution table.
- Tests first: pure progress maths in TypeScript, and the SQL in PGlite against the real `rpc.sql`.

## 7. Build order

1. Budgets: goals list, Today card, bars on the Money tab. No coins yet.
2. Savings goals and milestones.
3. Budget pledges.
4. "Sort the loot", if you choose it.

## 8. Trade-offs

- Lazy settlement means a month settles when you next open the app, not at midnight.
- Budgets read categories, so an unsorted payment counts against the all-spending cap but not against a category budget until you sort it.
- Titles instead of coins for savings keep the coin economy intact, but the reward is weaker.

## 9. Not in this plan

- Shared goals with the second person (needs the household plan first).
- Investment returns or bank balances. Habiteer only sees payments.
