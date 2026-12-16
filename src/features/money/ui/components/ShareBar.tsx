import { View } from "react-native";
import { theme } from "@/constants/theme";

/** One bar split by share: a segment per part, as wide as its percentage. */
export function ShareBar({ segments }: { segments: { key: string; pct: number; color: string }[] }) {
  const shown = segments.filter((s) => s.pct > 0);
  return (
    <View
      style={{ flexDirection: "row", height: 16, borderRadius: 8, overflow: "hidden", borderWidth: 2, borderColor: theme.color.ink, backgroundColor: "#fff" }}
      aria-label="Share of the month by category"
    >
      {shown.map((s, i) => (
        <View
          key={s.key}
          style={{ flex: s.pct, backgroundColor: s.color, borderRightWidth: i < shown.length - 1 ? 1.5 : 0, borderColor: theme.color.ink }}
        />
      ))}
    </View>
  );
}
