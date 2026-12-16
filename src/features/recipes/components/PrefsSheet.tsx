import { useState } from "react";
import { Text, View } from "react-native";
import { HardShadow } from "@/components/HardShadow";
import { MAX_SERVINGS } from "../constants";
import type { Diet, RecipePrefs, Spice } from "../types";
import { ChoiceChips } from "./ChoiceChips";
import { r } from "./styles";

const DIETS: { value: Diet; label: string }[] = [
  { value: "veg", label: "🥦 Veg" },
  { value: "egg", label: "🥚 Veg + egg" },
  { value: "nonveg", label: "🍗 Non-veg" },
];
const SPICES: { value: Spice; label: string }[] = [
  { value: "mild", label: "Mild" },
  { value: "medium", label: "Medium" },
  { value: "hot", label: "🌶️ Hot" },
];

/**
 * First-run settings: three taps, asked once. Editable later from the gear on
 * the recipe screen. Nothing is pre-selected for diet, because a wrong guess
 * there serves someone food they don't eat.
 */
export function PrefsSheet({
  initial,
  onSave,
  saving,
}: {
  initial: RecipePrefs | null;
  onSave: (p: RecipePrefs) => void;
  saving: boolean;
}) {
  const [diet, setDiet] = useState<Diet | null>(initial?.diet ?? null);
  const [spice, setSpice] = useState<Spice>(initial?.spice ?? "medium");
  const [servings, setServings] = useState(initial?.servings ?? 2);

  return (
    <HardShadow style={r.card}>
      <Text style={r.h2}>How do you eat?</Text>
      <ChoiceChips label="Diet" options={DIETS} value={diet} onChange={setDiet} />
      <Text style={r.h2}>Spice</Text>
      <ChoiceChips label="Spice" options={SPICES} value={spice} onChange={setSpice} />
      <Text style={r.h2}>Cooking for</Text>
      <ChoiceChips
        label="Servings"
        options={Array.from({ length: MAX_SERVINGS }, (_, i) => ({ value: i + 1, label: String(i + 1) }))}
        value={servings}
        onChange={setServings}
      />
      <View style={{ height: 4 }} />
      <HardShadow
        style={[r.button, (!diet || saving) && r.buttonQuiet]}
        disabled={!diet || saving}
        onPress={() => diet && onSave({ diet, spice, servings })}
      >
        <Text style={diet && !saving ? r.buttonText : r.buttonQuietText}>{saving ? "Saving…" : "Save"}</Text>
      </HardShadow>
    </HardShadow>
  );
}
