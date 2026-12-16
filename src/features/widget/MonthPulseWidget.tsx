import { FlexWidget, TextWidget } from "react-native-android-widget";
import { formatRupees } from "@/features/money/ui/derived";
import { formatMonth } from "@/features/money/ui/describe";
import { FONT, widgetPalette } from "./palette";
import { WidgetCardFrame } from "./WidgetCardFrame";
import { BudgetBarWidget } from "./BudgetBarWidget";
import { staleLabel, type MoneyWidgetSnapshot } from "./lifeSnapshot";

/**
 * Home-screen widget "Month pulse" (PLAN-widgets.md, 4×2): spent this month,
 * against last month by the same day, the overall budget bar and the card
 * part of the total. Tapping opens the Money tab. Shows "as of 4:30 pm" when
 * the numbers are older than 45 minutes (the background refresh failed or
 * hasn't run).
 */
export function MonthPulseWidget({ snapshot, dark, now }: { snapshot: MoneyWidgetSnapshot | null; dark?: boolean; now: string }) {
  const p = widgetPalette(dark);
  const rupees = (paise: number) => formatRupees(paise, { whole: true });
  const s = snapshot;
  const stale = s ? staleLabel(s.asOf, now) : null;

  return (
    <WidgetCardFrame dark={dark} contentPadding={12} rootUri="habiteer://money">
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
        <FlexWidget style={{ flex: 1 }}>
          <TextWidget
            text={s ? `📊 ${formatMonth(s.month, "short").toUpperCase()} · SPENT` : "📊 MONTH PULSE"}
            style={{ fontSize: 15, fontFamily: FONT.heading, color: p.text }}
          />
        </FlexWidget>
        {stale ? <TextWidget text={stale} style={{ fontSize: 9, fontFamily: FONT.mono, color: p.textFaded }} /> : null}
      </FlexWidget>

      {!s ? (
        <TextWidget text="Open Habiteer once to load your month." style={{ fontSize: 12, fontFamily: FONT.body, color: p.textFaded }} />
      ) : (
        <FlexWidget style={{ width: "match_parent", flexDirection: "column" }}>
          <TextWidget text={rupees(s.spentPaise)} style={{ fontSize: 26, fontFamily: FONT.mono, color: p.text }} />
          {s.paceLine ? (
            <TextWidget
              text={s.paceLine}
              style={{ fontSize: 11, fontFamily: FONT.body, color: s.paceDown ? p.success : p.ember, marginBottom: 5 }}
            />
          ) : null}
          {s.cap ? (
            <FlexWidget style={{ width: "match_parent", flexDirection: "column", marginBottom: 5 }}>
              <TextWidget
                text={`${s.cap.usedPct}% of ${rupees(s.cap.amountPaise)} · ${s.cap.pacePct}% of the month gone`}
                style={{ fontSize: 10, fontFamily: FONT.mono, color: p.textFaded, marginBottom: 3 }}
              />
              <BudgetBarWidget bar={s.cap} p={p} />
            </FlexWidget>
          ) : null}
          {s.cardPaise > 0 ? (
            <TextWidget text={`💳 On your card ${rupees(s.cardPaise)}`} style={{ fontSize: 11, fontFamily: FONT.mono, color: p.textFaded }} />
          ) : null}
        </FlexWidget>
      )}
    </WidgetCardFrame>
  );
}
