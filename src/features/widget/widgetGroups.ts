/**
 * Widget wake-ups (review batch 5). All ten widget types used to wake the
 * phone every 30 minutes, and most only redrew what they already showed. Now
 * one type per group keeps a period in app.config.ts and redraws the rest of
 * its group when it runs; the app redraws them all whenever it's open.
 *
 * Trade-off, stated: a widget whose group refresher isn't on the home screen
 * (a Combo alone, say) updates only when the app is opened.
 */
const HABIT_GROUP = ["HabitWidget", "TodayWidgetExpanded", "CompanionWidget", "StreakWidget", "ComboWidget", "QuestWidget"];
const LIFE_GROUP = ["SortWidget", "MonthPulseWidget", "BudgetWatchWidget", "PantryWidget"];

/** The widget types that keep a periodic update: both habit lists (they roll the day over) and Sort the loot. */
export const REFRESHERS = ["HabitWidget", "TodayWidgetExpanded", "SortWidget"] as const;

/** The widgets a refresher redraws after its own update. Empty for any widget that doesn't refresh itself. */
export function siblingsToRedraw(name: string): string[] {
  if (!(REFRESHERS as readonly string[]).includes(name)) return [];
  const group = HABIT_GROUP.includes(name) ? HABIT_GROUP : LIFE_GROUP;
  return group.filter((n) => n !== name);
}
