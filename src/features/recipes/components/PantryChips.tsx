import { useState, type RefObject } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import X from "lucide-react-native/icons/x";
import { HardShadow } from "@/components/HardShadow";
import { theme } from "@/constants/theme";
import { MAX_PANTRY_ITEMS } from "../constants";
import { splitChips, type PantryItem } from "../pantry";
import { displayName } from "../groceries";
import { r } from "./styles";

/**
 * The pantry as chips. Typing "onion, tomato, paneer" adds three chips. The
 * pantry is saved, so on a normal day you only tap off what ran out.
 */
export function PantryChips({
  items,
  onAdd,
  onRemove,
  inputRef,
}: {
  items: (PantryItem & { id: string })[];
  onAdd: (items: PantryItem[]) => void;
  onRemove: (id: string) => void;
  /** Lets the Recipes tab's + focus the input. */
  inputRef?: RefObject<TextInput | null>;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const parsed = splitChips(draft).filter((p) => !items.some((i) => i.key === p.key));
    if (parsed.length) onAdd(parsed);
    setDraft("");
  };
  const full = items.length >= MAX_PANTRY_ITEMS;

  return (
    <View style={{ gap: 10 }}>
      {items.length ? (
        <View style={r.chipRow}>
          {items.map((i) => (
            <Pressable key={i.id} style={r.chip} onPress={() => onRemove(i.id)} aria-label={`Remove ${i.name}`}>
              <Text style={r.chipText}>{displayName(i.name)}</Text>
              <X size={14} strokeWidth={2.5} color={theme.color.ink} />
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={r.muted}>Add what's in your kitchen. Salt, oil and basic spices are assumed.</Text>
      )}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput
          ref={inputRef}
          style={r.input}
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          editable={!full}
          returnKeyType="done"
          placeholder={full ? "Pantry is full (40 items)" : "onion, tomato, paneer"}
          placeholderTextColor="rgba(36,27,51,0.4)"
          aria-label="Add ingredients"
        />
        <HardShadow style={[r.button, { width: 64 }]} onPress={add} disabled={!draft.trim() || full}>
          <Text style={r.buttonText}>Add</Text>
        </HardShadow>
      </View>
    </View>
  );
}
