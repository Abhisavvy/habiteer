import { StyleSheet } from "react-native";
import { router } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
import { HardShadow } from "@/components/HardShadow";
import { theme } from "@/constants/theme";

/** The square back arrow used on pushed screens. `onPress` defaults to router.back(). */
export function BackButton({ onPress, label = "Back" }: { onPress?: () => void; label?: string }) {
  return (
    <HardShadow style={s.btn} onPress={onPress ?? (() => router.back())} aria-label={label}>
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
