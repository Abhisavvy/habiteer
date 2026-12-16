import { FlexWidget } from "react-native-android-widget";
import type { WidgetPalette } from "./palette";
import type { BudgetBar } from "./lifeSnapshot";

/** A budget's colour: on track, ahead of the month's pace, or over (the Money tab's PACE_COLOR). */
export function budgetColor(p: WidgetPalette, state: BudgetBar["state"]) {
  return state === "over" ? p.danger : state === "warn" ? p.gold : p.hero;
}

/** A rounded progress bar for one budget, filled to its share spent (capped at full). */
export function BudgetBarWidget({ bar, p }: { bar: BudgetBar; p: WidgetPalette }) {
  const pct = Math.max(0, Math.min(100, bar.usedPct));
  return (
    <FlexWidget
      style={{
        width: "match_parent",
        height: 12,
        flexDirection: "row",
        backgroundColor: p.checkbox,
        borderWidth: 2,
        borderColor: p.border,
        borderRadius: 999,
      }}
    >
      <FlexWidget style={{ flex: Math.max(4, pct), height: "match_parent", backgroundColor: budgetColor(p, bar.state), borderRadius: 999 }} />
      <FlexWidget style={{ flex: Math.max(0, 100 - pct) }} />
    </FlexWidget>
  );
}
