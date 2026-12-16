# UI consistency pass (16 Dec)

Problem: the screens from the v2 redesign (Today, Rewards, Stats, League,
Groups, Profile, Cosmetics) follow one design system. The money and food screens
added later drifted from it: plain titles, typewriter card headings, gold main
buttons, no dot background. Pop-ups follow three patterns. A device pass on 16
Dec listed every case.

Rule: the redesign's system wins everywhere. Each item below becomes one shared
style or component, so a screen can't drift again.

## Rules

1. **Screen titles.** Comic font (Bangers), capitals, 26. One shared
   `ScreenTitle`. This covers Money, Food, Quests, Goals, Payments, Bank
   balance, Spending, Money in, Sort, the forms, and Profile, which gets the
   title "PROFILE".
2. **Card headings.** Space Grotesk bold, 16–17. The typewriter font stays for
   numbers only, as `fonts.ts` already says. Small capital labels ("IN YOUR
   BANK") use Space Grotesk bold with letter spacing, like the redesign's
   section labels.
3. **Main buttons are violet.** The redesign's primary colour, as in Join, Save
   habit and the pop-up buttons. Gold stays for coins and for selected chips.
   This is one change in the money styles (Add budget, Create goal, My bank
   shows this, Save).
4. **Coin balance is one gold pill.** Today's pill becomes a `CoinBadge`, used
   on Today, Rewards and Goals.
5. **Dot paper background on every screen.** Today's halftone goes on Money,
   Food, Goals, Quests and the money screens, through one `Screen` wrapper.
6. **Pop-ups:**
   - Every form panel has a comic title and a ✕. Groups' join/create gets both.
   - Confirm dialogs keep their emoji style.
   - While a pop-up is open, the tab bar and the + button dim with the backdrop
     and don't take taps. Today they stay bright and tappable behind it.
7. **Empty states.** Rewards with none says what rewards are and how to add
   one, as Groups does.

## Trade-offs

- Violet main buttons on the money screens move them from the gold look you've
  been using. Gold still marks coins and selection, so it doesn't disappear.
- The dot background adds one drawn layer per screen. It sits behind the
  scroll, so it costs nothing per frame.
- Titles in capitals read louder on form screens ("ADD BUDGET"). That's how the
  redesign's own pop-ups already read ("NEW HABIT").

## Separate: test accounts in the League

- My database tests create 15 accounts in the live project, and they fill your
  League.
- Fix: a `profiles.is_test` flag (migration 0018), set for those accounts and
  by the test helper. League and leaderboard queries skip flagged accounts.
- Nothing is deleted, since the tests reuse those accounts.

## Checks

Unit tests stay green and tsc stays clean. For the League change: a PGlite
test that a test account never appears in standings. Then one screenshot
sweep of every screen and pop-up on the phone, compared against this list, and
the web build checked.
