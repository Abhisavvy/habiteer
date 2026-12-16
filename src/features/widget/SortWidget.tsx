import { FlexWidget, TextWidget } from "react-native-android-widget";
import { FONT, widgetPalette } from "./palette";
import { WidgetCardFrame } from "./WidgetCardFrame";
import type { MoneyWidgetSnapshot } from "./lifeSnapshot";

/**
 * Home-screen widget "Sort the loot" (PLAN-widgets.md, 3×1): payments waiting
 * to be sorted, and this week's Sort the Loot quest. Tapping opens the Sort
 * screen. Sorting is the chore that keeps Money true, and the quest pays for
 * it, so this is the nudge that closes that loop.
 */
export function SortWidget({ snapshot, dark }: { snapshot: MoneyWidgetSnapshot | null; dark?: boolean }) {
  const p = widgetPalette(dark);
  const n = snapshot?.toSort ?? null;
  // The count goes big with a small label beside it, so both fit next to the quest
  // badge in one 3×1 row (a stacked label was clipped by the row height on a phone).
  const big = n === null ? "—" : n === 0 ? "✓" : String(n);
  const small = n === null ? "OPEN HABITEER" : n === 0 ? "ALL SORTED" : "TO SORT";
  const q = snapshot?.sortQuest ?? null;
  const badge = q ? (q.claimed ? "LOOT ✓" : `${Math.min(q.progress, q.goal)}/${q.goal} · +${q.reward}🪙`) : null;

  return (
    <WidgetCardFrame dark={dark} contentPadding={9} rootUri="habiteer://money/sort">
      <FlexWidget style={{ width: "match_parent", height: "match_parent", flexDirection: "row", alignItems: "center" }}>
        <TextWidget text="💸" style={{ fontSize: 18, marginRight: 8 }} />
        <FlexWidget style={{ flex: 1, flexDirection: "row", alignItems: "center" }}>
          <TextWidget text={big} style={{ fontSize: 20, fontFamily: FONT.heading, color: p.text, marginRight: 6 }} maxLines={1} />
          <TextWidget text={small} style={{ fontSize: 10, fontFamily: FONT.mono, color: p.textFaded }} maxLines={1} />
        </FlexWidget>
        {badge ? (
          <FlexWidget
            style={{ backgroundColor: p.gold, borderWidth: 2, borderColor: p.border, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 }}
          >
            <TextWidget text={badge} style={{ fontSize: 10, fontFamily: FONT.mono, color: p.border }} />
          </FlexWidget>
        ) : null}
      </FlexWidget>
    </WidgetCardFrame>
  );
}
