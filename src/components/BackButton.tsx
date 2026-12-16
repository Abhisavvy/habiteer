import { StyleSheet } from "react-native";
import { router } from "expo-router";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import { HardShadow } from "@/components/HardShadow";
import { theme } from "@/constants/theme";
import { goBack } from "@/features/navigation/goBack";

/**
 * The square back arrow on every pushed screen. It goes back, or to `fallback`
 * (the screen's parent, Today by default) when nothing is behind it, as when a
 * widget, a link or a web refresh opened the screen.
 */
export function BackButton({ onPress, label = "Back", fallback }: { onPress?: () => void; label?: string; fallback?: string }) {
  return (
    <HardShadow style={s.btn} onPress={onPress ?? (() => goBack(fallback, router))} aria-label={label}>
      <ArrowLeft size={18} strokeWidth={2.5} color={theme.color.ink} />
    </HardShadow>
  );
}

const s = StyleSheet.create({
  btn: {
    width: 36, height: 36, borderWidth: theme.border, borderColor: theme.color.ink, backgroundColor: "#fff", borderRadius: 10,
    alignItems: "center", justifyContent: "center",
    shadowColor: theme.color.ink, shadowOffset: { width: 2, height: 2 }, shadowOpacity: 1, shadowRadius: 0, elevation: 2,
  },
});
