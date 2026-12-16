import { Pressable, Text, View } from "react-native";
import { useMoneyUnit, type MoneyUnit } from "../viewStore";
import { m } from "./styles";

const OPTIONS: { unit: MoneyUnit; label: string; name: string }[] = [
  { unit: "rupees", label: "₹", name: "Show rupees" },
  { unit: "percent", label: "%", name: "Show share of the month" },
];

/** The ₹ | % switch for category views. */
export function UnitToggle() {
  const unit = useMoneyUnit((s) => s.unit);
  const setUnit = useMoneyUnit((s) => s.setUnit);
  return (
    <View style={{ flexDirection: "row", gap: 6 }}>
      {OPTIONS.map((o) => (
        <Pressable
          key={o.unit}
          onPress={() => setUnit(o.unit)}
          style={[m.chip, { paddingHorizontal: 10, paddingVertical: 4, minWidth: 34, alignItems: "center" }, unit === o.unit && m.chipOn]}
          aria-label={o.name}
          aria-selected={unit === o.unit}
        >
          <Text style={m.chipText}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
