import { View, Text, Pressable, StyleSheet } from "react-native";
import Svg, { Path, Rect, Circle } from "react-native-svg";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HardShadow } from "@/components/HardShadow";
import { theme } from "@/constants/theme";
import { fonts } from "@/constants/fonts";
import { useAddAction } from "@/features/navigation/addAction";
import { useOverlays } from "@/features/navigation/overlays";
import { SCRIM_TINT } from "@/components/Modal";
import { feedbackLight } from "@/features/feedback/feedback";

const TABS: { name: string; label: string }[] = [
  { name: "index", label: "Today" },
  { name: "money", label: "Money" },
  { name: "recipes", label: "Food" },
  { name: "groups", label: "Groups" },
];

const ACTIVE = theme.color.gold;
const INACTIVE = "rgba(247,236,211,0.55)"; // parchment @55% on the dark bar

/**
 * Per-tab icon with a solid-gold FILLED form when the tab is active and a
 * parchment-dim OUTLINE form when it isn't — matching the mockup's HUD, where
 * the current tab reads as a bold filled glyph and the rest as thin outlines.
 */
function TabIcon({ name, active }: { name: string; active: boolean }) {
  const color = active ? ACTIVE : INACTIVE;
  const S = 24;
  const stroke = { fill: "none", stroke: color, strokeWidth: 2.1, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

  switch (name) {
    case "index": // house
      return active ? (
        <Svg width={S} height={S} viewBox="0 0 24 24">
          <Path d="M3 11.2 12 3l9 8.2V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" fill={color} />
        </Svg>
      ) : (
        <Svg width={S} height={S} viewBox="0 0 24 24">
          <Path d="M3 11.2 12 3l9 8.2V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" {...stroke} />
        </Svg>
      );
    case "money": // banknote with a coin
      return active ? (
        <Svg width={S} height={S} viewBox="0 0 24 24">
          <Rect x="2.5" y="6" width="19" height="12.5" rx="2.2" fill={color} />
          <Circle cx="12" cy="12.25" r="3.1" fill={theme.color.ink} />
          <Circle cx="12" cy="12.25" r="1.5" fill={color} />
        </Svg>
      ) : (
        <Svg width={S} height={S} viewBox="0 0 24 24">
          <Rect x="2.8" y="6.2" width="18.4" height="12.1" rx="2.2" {...stroke} />
          <Circle cx="12" cy="12.25" r="2.9" {...stroke} />
          <Path d="M6.2 9.4v.01M17.8 15.1v.01" {...stroke} />
        </Svg>
      );
    case "recipes": // cooking pot with steam
      return active ? (
        <Svg width={S} height={S} viewBox="0 0 24 24">
          <Path d="M3.5 11h17v5.5a3.5 3.5 0 0 1-3.5 3.5H7a3.5 3.5 0 0 1-3.5-3.5z" fill={color} />
          <Rect x="1.6" y="10.2" width="20.8" height="2.2" rx="1.1" fill={color} />
          <Path d="M9 3.6c-.9 1 .9 1.9 0 3M12.5 3.6c-.9 1 .9 1.9 0 3M16 3.6c-.9 1 .9 1.9 0 3" {...stroke} />
        </Svg>
      ) : (
        <Svg width={S} height={S} viewBox="0 0 24 24">
          <Path d="M3.8 11.3h16.4v5.2a3.5 3.5 0 0 1-3.5 3.5H7.3a3.5 3.5 0 0 1-3.5-3.5z" {...stroke} />
          <Path d="M2 11.3h20" {...stroke} />
          <Path d="M9 3.6c-.9 1 .9 1.9 0 3M12.5 3.6c-.9 1 .9 1.9 0 3M16 3.6c-.9 1 .9 1.9 0 3" {...stroke} />
        </Svg>
      );
    case "groups": // two people
      return active ? (
        <Svg width={S} height={S} viewBox="0 0 24 24">
          <Circle cx="16.4" cy="9" r="2.7" fill={color} />
          <Path d="M15.4 14.4c2.9 0 5.1 1.9 5.1 5a.6.6 0 0 1-.6.6h-4.2z" fill={color} />
          <Circle cx="9" cy="8.4" r="3.5" fill={color} />
          <Path d="M9 14.2c3.3 0 6 2 6 5.4a.7.7 0 0 1-.7.7H3.7a.7.7 0 0 1-.7-.7c0-3.4 2.7-5.4 6-5.4z" fill={color} />
        </Svg>
      ) : (
        <Svg width={S} height={S} viewBox="0 0 24 24">
          <Circle cx="9" cy="8.4" r="3.4" {...stroke} />
          <Path d="M3.3 20c0-3.4 2.7-5.4 5.7-5.4s5.7 2 5.7 5.4" {...stroke} />
          <Path d="M15.6 5.5a2.7 2.7 0 0 1 0 5.2" {...stroke} />
          <Path d="M17.6 14.7c1.9.6 3.4 2 3.4 4.4v.9" {...stroke} />
        </Svg>
      );
    default:
      return null;
  }
}

/**
 * Comic-RPG bottom HUD (P2, Direction A): a floating dark-ink island with a
 * 52px center well the raised ember "+" sits in. The active tab reads as a
 * solid gold glyph, the rest as parchment-dim outlines. 4 tabs
 * (Today/Money/Recipes/Groups, PLAN-money-insights.md §2); Rewards and
 * weekly quests are cards on Today, the league is off (its code was removed
 * in review batch 6), and Profile lives on the Ember header tile.
 * Passed to expo-router's Tabs via the `tabBar` render prop.
 */
export function BottomHUD({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const handler = useAddAction((s) => s.handler);
  const trigger = useAddAction((s) => s.trigger);
  // While a pop-up is open the bar sits under the same backdrop and takes no
  // taps, and the "+" hides (PLAN-ui-consistency.md §6).
  const dimmed = useOverlays((s) => s.open > 0);

  const tabEls = TABS.map((tab) => {
    const routeIndex = state.routes.findIndex((r) => r.name === tab.name);
    if (routeIndex === -1) return null;
    const route = state.routes[routeIndex];
    const isFocused = state.index === routeIndex;
    return (
      <Pressable
        key={route.key}
        style={styles.tab}
        onPress={() => {
          feedbackLight();
          const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
          if (!isFocused && !event.defaultPrevented) navigation.navigate(route.name);
        }}
        aria-label={tab.label}
      >
        <TabIcon name={tab.name} active={isFocused} />
        <Text style={[styles.label, { color: isFocused ? ACTIVE : INACTIVE }]}>{tab.label}</Text>
      </Pressable>
    );
  });

  return (
    <View style={[styles.wrap, { paddingBottom: insets.bottom + 8 }]} pointerEvents={dimmed ? "none" : "box-none"}>
      {handler && !dimmed && (
        <View style={styles.floatWrap} pointerEvents="box-none">
          <HardShadow style={styles.floatBtn} onPress={trigger} aria-label="Add">
            <Svg width={30} height={30} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={3.4} strokeLinecap="round">
              <Path d="M12 5v14M5 12h14" />
            </Svg>
          </HardShadow>
        </View>
      )}
      <View style={styles.bar}>
        {tabEls[0]}
        {tabEls[1]}
        <View style={styles.centerWell} />
        {tabEls[2]}
        {tabEls[3]}
      </View>
      {dimmed ? <View style={[StyleSheet.absoluteFillObject, { backgroundColor: SCRIM_TINT }]} pointerEvents="none" /> : null}
    </View>
  );
}

const INK = theme.color.ink;
const styles = StyleSheet.create({
  // The island floats with side + bottom margins over the parchment ground.
  wrap: { paddingHorizontal: 12, paddingTop: 4, backgroundColor: "transparent" },
  floatWrap: { position: "absolute", top: -20, left: 0, right: 0, alignItems: "center", zIndex: 2 },
  floatBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: theme.color.ember,
    borderWidth: theme.borders.standard,
    borderColor: INK,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: INK,
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 3,
  },
  bar: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    backgroundColor: INK,
    borderRadius: 16,
    paddingTop: 9,
    paddingBottom: 9,
    paddingHorizontal: 16,
  },
  tab: { width: 54, alignItems: "center", gap: 3 },
  centerWell: { width: 52 },
  label: { fontWeight: "700", fontSize: 9, fontFamily: fonts.display700 },
});
