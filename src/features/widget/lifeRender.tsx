import { SortWidget } from "./SortWidget";
import { MonthPulseWidget } from "./MonthPulseWidget";
import { BudgetWatchWidget } from "./BudgetWatchWidget";
import { PantryWidget } from "./PantryWidget";
import { pantryRowsForHeight, type MoneyWidgetSnapshot, type PantryWidgetSnapshot } from "./lifeSnapshot";

/** The Money and Food widgets (PLAN-widgets.md), registered in app.config.ts under these names. */
export const LIFE_WIDGETS = {
  SORT: "SortWidget",
  PULSE: "MonthPulseWidget",
  BUDGET: "BudgetWatchWidget",
  PANTRY: "PantryWidget",
} as const;

const LIFE_NAMES: readonly string[] = Object.values(LIFE_WIDGETS);

/** True for the Money and Food widgets, which render from their own snapshots, not the habit one. */
export const isLifeWidget = (name: string): boolean => LIFE_NAMES.includes(name);

/**
 * Light and dark renders of one Money or Food widget. Shared by the task
 * handler (background) and useWidgetSync (app open), so both draw the same
 * thing. `heightDp` sizes the Pantry list; `now` decides the "as of" label.
 */
export function renderLifeWidget(
  name: string,
  money: MoneyWidgetSnapshot | null,
  pantry: PantryWidgetSnapshot | null,
  heightDp: number,
  now: string,
) {
  switch (name) {
    case LIFE_WIDGETS.SORT:
      return { light: <SortWidget snapshot={money} />, dark: <SortWidget snapshot={money} dark /> };
    case LIFE_WIDGETS.PULSE:
      return { light: <MonthPulseWidget snapshot={money} now={now} />, dark: <MonthPulseWidget snapshot={money} now={now} dark /> };
    case LIFE_WIDGETS.BUDGET:
      return { light: <BudgetWatchWidget snapshot={money} />, dark: <BudgetWatchWidget snapshot={money} dark /> };
    case LIFE_WIDGETS.PANTRY: {
      const rows = pantryRowsForHeight(heightDp);
      return { light: <PantryWidget snapshot={pantry} rows={rows} />, dark: <PantryWidget snapshot={pantry} rows={rows} dark /> };
    }
    default:
      return null;
  }
}
