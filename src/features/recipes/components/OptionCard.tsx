import { Text, View } from "react-native";
import { HardShadow } from "@/components/HardShadow";
import type { RecipeOption } from "../types";
import { r } from "./styles";

/** One of the three short options. Shows how much of it the pantry already covers. */
export function OptionCard({ option, onPick, disabled }: { option: RecipeOption; onPick: () => void; disabled: boolean }) {
  const have = option.uses.length;
  return (
    <HardShadow style={r.card} onPress={onPick} disabled={disabled} haptic="medium">
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <Text style={[r.h2, { flex: 1 }]}>{option.title}</Text>
        <Text style={r.mono}>⏱ {option.minutes}m</Text>
      </View>
      {option.blurb ? <Text style={r.body}>{option.blurb}</Text> : null}
      <Text style={r.muted}>
        Uses {have} of yours
        {option.missing.length ? ` · needs ${option.missing.join(", ")}` : " · nothing to buy"}
      </Text>
    </HardShadow>
  );
}
