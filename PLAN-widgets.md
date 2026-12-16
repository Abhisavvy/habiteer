# Money and Food widgets, plus web UI fixes (16 Dec)

Scope: four new Android home-screen widgets and six UI fixes found by walking
the web build. Everything ships in the next phone build; the UI fixes also go
to the web build right away.

## UI fixes

1. **The "+" button vanishes on Money, Food and Groups (web).** Each tab
   registers its "+" action on focus and clears it on blur. On the web the old
   tab's blur runs after the new tab's focus, so the clear wipes the new
   action. Fix: `setHandler` returns a disposer that clears only its own
   handler. The five screens that register one use it. Store test.
2. **Rewards card shadow is taller than the card (Today).** The row stretches
   the shadow but not the card face. Fix: the row stops stretching, and each
   card keeps its own shadow.
3. **Grocery name box is squashed (web).** The input has `flex: 1` inside a
   column. Fix: the name input doesn't flex.
4. **Money totals mix paise and whole rupees.** Dashboard numbers round to
   whole rupees (₹12,345). Payment rows and details keep paise. Tests.
5. **Grocery names show as typed ("paneer").** Lists show a capital first
   letter. Stored names are unchanged. Tests.
6. **Sorting on a desktop is mouse-only.** On the web, keys 1–4 file into the
   four shown categories, T marks Transfer and S skips. The key mapping is a
   pure function with tests.

## Widgets

Data:
- `MoneyWidgetSnapshot`: payments to sort, the Sort the Loot quest progress
  and reward, spent this month, pace against last month, the overall budget
  bar, the card total, and the budget most at risk. Pure builder, tests.
- `PantryWidgetSnapshot`: in-stock items with amounts, and the count. Pure
  builder, tests.
- Stored next to the habit snapshot under their own keys.

Refresh:
- The app writes both snapshots whenever its money or pantry data changes.
- Money widgets also refetch from Supabase on Android's 30-minute widget
  update, with the signed-in session. On failure they keep the last snapshot
  and show its time.

The four widgets:
1. **Sort the loot (2×1).** "217 to sort" and the quest line. Opens Sort.
2. **Pantry (3×3).** In-stock items; ✕ marks one ran out (optimistic, like
   the habit tap). A Cook button opens Food on Cook.
3. **Month pulse (3×2).** Spent, the pace line, the budget bar and the card
   total. Opens Money.
4. **Budget watch (2×1).** Picks the budget most at risk by itself; red when
   over. Opens Budgets. Pinning one category needs an Android settings
   screen, so that comes later.

Links: `habiteer://money/sort`, `habiteer://recipes?mode=cook`,
`habiteer://money`, `habiteer://goals`.

Preview images are generated PNGs.

## Checks

- Unit tests for the snapshot builders, the "+" store, rupee rounding, name
  display and sort keys. Seen fail first, then pass.
- tsc clean, full unit suite green, web build deployed and re-checked.
- Widget looks and taps are checked on the phone after the batch build.
