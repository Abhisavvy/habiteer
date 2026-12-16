import { Pressable, Text, View } from "react-native";
import { r } from "./styles";

/** A row of single-choice chips (cuisine, time cap, diet, spice). */
export function ChoiceChips<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <View style={r.chipRow} accessibilityRole="radiogroup" aria-label={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            style={[r.chip, on && r.chipOn]}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
          >
            <Text style={r.chipText}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
