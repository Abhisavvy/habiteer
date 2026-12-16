import { FlexWidget, TextWidget } from "react-native-android-widget";
import { FONT, widgetPalette } from "./palette";
import { WidgetCardFrame } from "./WidgetCardFrame";
import type { PantryWidgetSnapshot } from "./lifeSnapshot";

/** Click action for a row's ✕ (taskHandler marks the item ran out). */
export const RAN_OUT_ACTION = "RAN_OUT";

/**
 * Home-screen widget "Pantry" (PLAN-widgets.md, 3×3): what's in stock, with
 * a ✕ on each row that marks it ran out from the home screen (optimistic,
 * like the habit tap), and a Cook button that opens Food on Cook.
 *
 * The card root carries no click: this library stacks every click region
 * flat, so a full-card OPEN_APP would sit under the rows' ✕ hitboxes and
 * swallow them (see WidgetCardFrame's rootOpensApp). The header and the Cook
 * button each open their own link instead.
 */
export function PantryWidget({ snapshot, dark, rows }: { snapshot: PantryWidgetSnapshot | null; dark?: boolean; rows: number }) {
  const p = widgetPalette(dark);
  const shown = snapshot ? snapshot.items.slice(0, rows) : [];
  const more = snapshot ? snapshot.total - shown.length : 0;

  return (
    <WidgetCardFrame dark={dark} contentPadding={12} rootOpensApp={false}>
      <FlexWidget
        style={{ width: "match_parent", flexDirection: "row", alignItems: "center", marginBottom: 6 }}
        clickAction="OPEN_URI"
        clickActionData={{ uri: "habiteer://recipes" }}
      >
        <TextWidget
          text={snapshot ? `🥕 PANTRY · ${snapshot.total}` : "🥕 PANTRY"}
          style={{ fontSize: 15, fontFamily: FONT.heading, color: p.text }}
        />
      </FlexWidget>

      <FlexWidget style={{ width: "match_parent", flex: 1, flexDirection: "column" }}>
        {!snapshot ? (
          <TextWidget text="Open Habiteer once to load your groceries." style={{ fontSize: 11, fontFamily: FONT.body, color: p.textFaded }} />
        ) : shown.length === 0 ? (
          <TextWidget text="Nothing in stock. Add what you bought in Food." style={{ fontSize: 11, fontFamily: FONT.body, color: p.textFaded }} />
        ) : (
          shown.map((item) => (
            <FlexWidget key={item.id} style={{ width: "match_parent", height: 28, flexDirection: "row", alignItems: "center" }}>
              <FlexWidget style={{ flex: 1, flexDirection: "row", alignItems: "center" }}>
                <TextWidget text={item.name} style={{ fontSize: 12, fontFamily: FONT.body, color: p.text }} maxLines={1} />
                {item.amount ? (
                  <TextWidget text={`  ${item.amount}`} style={{ fontSize: 10, fontFamily: FONT.mono, color: p.textFaded }} maxLines={1} />
                ) : null}
              </FlexWidget>
              <FlexWidget
                style={{
                  width: 24,
                  height: 22,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: p.checkbox,
                  borderWidth: 2,
                  borderColor: p.border,
                  borderRadius: 6,
                }}
                clickAction={RAN_OUT_ACTION}
                clickActionData={{ id: item.id }}
              >
                <TextWidget text="✕" style={{ fontSize: 11, fontFamily: FONT.mono, color: p.text }} />
              </FlexWidget>
            </FlexWidget>
          ))
        )}
        {more > 0 ? <TextWidget text={`+${more} more`} style={{ fontSize: 10, fontFamily: FONT.mono, color: p.textFaded }} /> : null}
      </FlexWidget>

      <FlexWidget
        style={{
          width: "match_parent",
          height: 30,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: p.gold,
          borderWidth: 2,
          borderColor: p.border,
          borderRadius: 9,
          marginTop: 6,
        }}
        clickAction="OPEN_URI"
        clickActionData={{ uri: "habiteer://recipes?mode=cook" }}
      >
        <TextWidget text="🍳 COOK WITH THIS" style={{ fontSize: 14, fontFamily: FONT.heading, color: p.border }} />
      </FlexWidget>
    </WidgetCardFrame>
  );
}
