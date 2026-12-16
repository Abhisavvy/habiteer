import { useRef, useState, type RefObject } from "react";
import { Alert, Pressable, Text, TextInput, View } from "react-native";
import Minus from "lucide-react-native/icons/minus";
import Plus from "lucide-react-native/icons/plus";
import X from "lucide-react-native/icons/x";
import { HardShadow } from "@/components/HardShadow";
import { theme } from "@/constants/theme";
import { GROCERY_UNITS } from "../constants";
import {
  addAmounts, displayName, formatAmount, parseQuantity, rememberedMatches, stepAmount, type Grocery, type GroceryUnit,
} from "../groceries";
import { normalizeItem } from "../pantry";
import { r } from "./styles";

type Save = { name: string; quantity: number | null; unit: GroceryUnit | null };

/**
 * Groceries (PLAN-groceries.md). Log an item once; after that it's one tap
 * on its chip and an amount, with its last unit already picked. Typing a
 * letter offers every remembered item; an in-stock pick adds to its amount. In-stock
 * rows step their amount with − and +; reaching zero, or ×, marks it ran
 * out, and the item stays remembered. Long-press a remembered chip to
 * forget it.
 */
export function Groceries({
  items,
  busy,
  onSave,
  onUpdate,
  onRanOut,
  onForget,
  inputRef,
}: {
  items: Grocery[];
  busy: boolean;
  onSave: (g: Save) => void;
  onUpdate: (id: string, quantity: number, unit: GroceryUnit | null) => void;
  onRanOut: (id: string) => void;
  onForget: (id: string) => void;
  /** Lets the footer + focus the name field. */
  inputRef?: RefObject<TextInput | null>;
}) {
  const [name, setName] = useState("");
  const [qty, setQty] = useState("");
  const [unit, setUnit] = useState<GroceryUnit | null>(null);
  const qtyRef = useRef<TextInput | null>(null);

  const key = normalizeItem(name)?.key ?? "";
  const known = items.find((i) => i.key === key);
  const stocked = items.filter((i) => i.inStock).sort((a, b) => a.name.localeCompare(b.name));
  const remembered = rememberedMatches(name, items);
  const quantity = qty.trim() ? parseQuantity(qty) : null;
  const badQty = qty.trim() !== "" && quantity === null;

  const pick = (g: Grocery) => {
    setName(g.name);
    setUnit(g.unit);
    setQty("");
    setTimeout(() => qtyRef.current?.focus(), 50);
  };
  const reset = () => {
    setName("");
    setQty("");
    setUnit(null);
  };
  const add = () => {
    if (!key || badQty) return;
    const incoming = { quantity, unit };
    // Buying more of something in stock adds to it.
    const next = known?.inStock ? addAmounts({ quantity: known.quantity, unit: known.unit }, incoming) : incoming;
    onSave({ name: known?.name ?? name.trim(), ...next });
    reset();
  };
  const forget = (g: Grocery) =>
    Alert.alert(`Forget ${displayName(g.name)}?`, "It stops showing up as a quick pick. You can always add it again.", [
      { text: "Keep it", style: "cancel" },
      { text: "Forget", style: "destructive", onPress: () => onForget(g.id) },
    ]);

  return (
    <>
      <HardShadow style={r.card}>
        <Text style={r.h2}>Add groceries</Text>
        <TextInput
          ref={inputRef}
          // r.input's flex: 1 is for row layouts. In this column it becomes a 0 flex-basis on the
          // web, which beats height and squashes the box to a line; minHeight wins over the basis.
          style={[r.input, { flex: 0, minHeight: 44 }]}
          value={name}
          onChangeText={(t) => {
            setName(t);
            const g = items.find((i) => i.key === normalizeItem(t)?.key);
            if (g && unit === null) setUnit(g.unit);
          }}
          onSubmitEditing={() => qtyRef.current?.focus()}
          returnKeyType="next"
          placeholder="Milk, paneer, eggs…"
          placeholderTextColor="rgba(36,27,51,0.4)"
          maxLength={40}
          aria-label="Grocery name"
        />
        {remembered.length && !known ? (
          <View style={{ gap: 6 }}>
            <Text style={r.muted}>{name.trim() ? "You've had these" : "Ran out · tap to restock"}</Text>
            <View style={r.chipRow}>
              {remembered.map((g) => (
                <Pressable
                  key={g.id}
                  style={r.chip}
                  onPress={() => pick(g)}
                  onLongPress={() => forget(g)}
                  aria-label={g.inStock ? `Add more ${g.name}` : `Restock ${g.name}`}
                >
                  <Text style={r.chipText}>
                    + {displayName(g.name)}
                    {g.inStock ? <Text style={r.mono}>{`  ${formatAmount(g.quantity, g.unit) || "in stock"}`}</Text> : null}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <TextInput
            ref={qtyRef}
            style={[r.input, { flex: 0, width: 96 }]}
            value={qty}
            onChangeText={setQty}
            onSubmitEditing={add}
            keyboardType="decimal-pad"
            placeholder="Amount"
            placeholderTextColor="rgba(36,27,51,0.4)"
            aria-label="Amount"
          />
          <Text style={[r.muted, { flex: 1 }]}>
            {known?.inStock ? `In stock: ${formatAmount(known.quantity, known.unit) || "some"}. This adds to it.` : "Optional. Leave blank if you don't know."}
          </Text>
        </View>
        {badQty ? <Text style={[r.muted, { color: theme.color.danger }]}>Use a number, like 1.5 or 500.</Text> : null}
        <View style={r.chipRow}>
          {GROCERY_UNITS.map((u) => (
            <Pressable key={u} style={[r.chip, unit === u && r.chipOn]} onPress={() => setUnit(unit === u ? null : u)} aria-label={`Unit ${u}`}>
              <Text style={r.chipText}>{u}</Text>
            </Pressable>
          ))}
        </View>
        <HardShadow style={[r.button, (!key || badQty || busy) && r.buttonQuiet]} disabled={!key || badQty || busy} onPress={add} haptic="medium">
          <Text style={key && !badQty && !busy ? r.buttonText : r.buttonQuietText}>
            {known?.inStock ? `Add to ${displayName(known.name)}` : known ? `Restock ${displayName(known.name)}` : "Add"}
          </Text>
        </HardShadow>
      </HardShadow>

      <HardShadow style={r.card}>
        <Text style={r.h2}>In stock{stocked.length ? ` · ${stocked.length}` : ""}</Text>
        {stocked.length === 0 ? <Text style={r.muted}>Nothing in stock yet. Add what you bought.</Text> : null}
        {stocked.map((g) => (
          <View key={g.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={[r.body, { flex: 1 }]} numberOfLines={1}>
              {displayName(g.name)}
              {g.quantity !== null ? <Text style={r.mono}>{`  ${formatAmount(g.quantity, g.unit)}`}</Text> : null}
            </Text>
            <Pressable
              style={[r.chip, { paddingHorizontal: 8 }]}
              disabled={busy}
              onPress={() => {
                const next = stepAmount(g.quantity, g.unit, -1);
                if (next === 0) onRanOut(g.id);
                else onUpdate(g.id, next, g.unit);
              }}
              aria-label={`Less ${g.name}`}
            >
              <Minus size={14} strokeWidth={2.5} color={theme.color.ink} />
            </Pressable>
            <Pressable
              style={[r.chip, { paddingHorizontal: 8 }]}
              disabled={busy}
              onPress={() => onUpdate(g.id, stepAmount(g.quantity, g.unit, 1), g.unit)}
              aria-label={`More ${g.name}`}
            >
              <Plus size={14} strokeWidth={2.5} color={theme.color.ink} />
            </Pressable>
            <Pressable style={[r.chip, { paddingHorizontal: 8 }]} disabled={busy} onPress={() => onRanOut(g.id)} aria-label={`${g.name} ran out`}>
              <X size={14} strokeWidth={2.5} color={theme.color.ink} />
            </Pressable>
          </View>
        ))}
        {stocked.length ? <Text style={r.muted}>× or − to zero means it ran out. It stays remembered for next time.</Text> : null}
      </HardShadow>
    </>
  );
}
