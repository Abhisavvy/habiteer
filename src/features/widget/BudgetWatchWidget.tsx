import { FlexWidget, TextWidget } from "react-native-android-widget";
import { formatRupees } from "@/features/money/ui/derived";
import { FONT, widgetPalette } from "./palette";
import { WidgetCardFrame } from "./WidgetCardFrame";
import { BudgetBarWidget, budgetColor } from "./BudgetBarWidget";
import type { MoneyWidgetSnapshot } from "./lifeSnapshot";

/**
 * Home-screen widget "Budget watch" (PLAN-widgets.md, 2×2): the category
 * budget most at risk this month, picked by itself (over beats ahead of pace
 * beats on track). Red when over. Tapping opens Budgets. Pinning one
 * category would need an Android settings screen; that can come later.
 */
export function BudgetWatchWidget({ snapshot, dark }: { snapshot: MoneyWidgetSnapshot | null; dark?: boolean }) {
  const p = widgetPalette(dark);
  const rupees = (paise: number) => formatRupees(paise, { whole: true });
  const w = snapshot?.watch ?? null;

  return (
    <WidgetCardFrame dark={dark} contentPadding={12} rootUri="habiteer://goals">
      <TextWidget text="👀 BUDGET WATCH" style={{ fontSize: 14, fontFamily: FONT.heading, color: p.text, marginBottom: 4 }} />
      {!w ? (
        <TextWidget
          text={snapshot ? "No category budgets yet. Tap to set one." : "Open Habiteer once to load your budgets."}
          style={{ fontSize: 11, fontFamily: FONT.body, color: p.textFaded }}
        />
      ) : (
        <FlexWidget style={{ width: "match_parent", flexDirection: "column" }}>
          <TextWidget text={w.name} style={{ fontSize: 17, fontFamily: FONT.body, color: p.text }} maxLines={1} />
          <TextWidget
            text={`${rupees(w.spentPaise)} / ${rupees(w.amountPaise)}`}
            style={{ fontSize: 12, fontFamily: FONT.mono, color: w.state === "over" ? budgetColor(p, w.state) : p.text, marginBottom: 5 }}
          />
          <BudgetBarWidget bar={w} p={p} />
          <TextWidget
            text={w.state === "over" ? `Over by ${rupees(w.spentPaise - w.amountPaise)}` : `${w.usedPct}% used · ${w.pacePct}% of the month gone`}
            style={{ fontSize: 9, fontFamily: FONT.mono, color: p.textFaded, marginTop: 4 }}
          />
        </FlexWidget>
      )}
    </WidgetCardFrame>
  );
}
