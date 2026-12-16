import { Pressable, StyleSheet, Text, View } from "react-native";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { theme } from "@/constants/theme";
import { fonts } from "@/constants/fonts";
import { formatMonth } from "../describe";
import { shiftMonth } from "../insights";

/** ‹ Dec 2026 ›. Never moves past `latest` (the current month). */
export function MonthSwitcher({ month, latest, onChange }: { month: string; latest: string; onChange: (m: string) => void }) {
  const atLatest = month >= latest;
  return (
    <View style={s.wrap}>
      <Pressable style={s.arrow} onPress={() => onChange(shiftMonth(month, -1))} aria-label="Previous month" hitSlop={8}>
        <ChevronLeft size={20} strokeWidth={2.6} color={theme.color.ink} />
      </Pressable>
      <Text style={s.label}>{formatMonth(month)}</Text>
      <Pressable
        style={[s.arrow, atLatest && { opacity: 0.25 }]}
        disabled={atLatest}
        onPress={() => onChange(shiftMonth(month, 1))}
        aria-label="Next month"
        hitSlop={8}
      >
        <ChevronRight size={20} strokeWidth={2.6} color={theme.color.ink} />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flexDirection: "row", alignItems: "center", gap: 6 },
  arrow: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  label: { minWidth: 84, textAlign: "center", fontSize: 15, color: theme.color.ink, fontFamily: fonts.mono700 },
});
