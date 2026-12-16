import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { HardShadow } from "@/components/HardShadow";
import type { GroceryLine } from "../api";
import { formatAmount, type Grocery } from "../groceries";
import { defaultChoice } from "../zepto";
import { r } from "./styles";

type Choice = { itemName: string } | { notFood: true };

const day = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
};

/**
 * "From Zepto": order lines no rule covers yet (PLAN-groceries.md, G2). One
 * tap on the suggestion files a line and remembers the product, so the next
 * order files it on its own. "Not food" skips a product for good. "Other"
 * names it yourself.
 */
export function ZeptoInbox({
  lines,
  groceries,
  busy,
  onSort,
}: {
  lines: GroceryLine[];
  groceries: Grocery[];
  busy: boolean;
  onSort: (items: { line: GroceryLine; choice: Choice }[]) => void;
}) {
  const [naming, setNaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  if (!lines.length) return null;

  const suggested = lines
    .map((line) => ({ line, choice: defaultChoice(line.product, groceries) }))
    .filter((x): x is { line: GroceryLine; choice: Choice } => x.choice !== null);
  const submitName = (line: GroceryLine) => {
    if (!draft.trim()) return;
    onSort([{ line, choice: { itemName: draft.trim() } }]);
    setNaming(null);
    setDraft("");
  };

  return (
    <HardShadow style={r.card}>
      <Text style={r.h2}>From Zepto · {lines.length} to sort</Text>
      <Text style={r.muted}>Tap what each one is. Next time it files itself.</Text>
      {lines.map((line) => {
        const choice = defaultChoice(line.product, groceries);
        const amount = formatAmount(line.quantity, line.unit) || line.pack;
        return (
          <View key={line.id} style={{ gap: 6, paddingTop: 6 }}>
            <Text style={r.body} numberOfLines={2}>{line.product}</Text>
            <Text style={r.muted}>
              {amount}
              {line.units > 1 ? ` (${line.units} × ${line.pack})` : ""} · {day(line.orderedOn)}
            </Text>
            {naming === line.id ? (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <TextInput
                  style={r.input}
                  value={draft}
                  onChangeText={setDraft}
                  onSubmitEditing={() => submitName(line)}
                  autoFocus
                  maxLength={40}
                  placeholder="What is it? Milk, rice…"
                  placeholderTextColor="rgba(36,27,51,0.4)"
                  aria-label="Grocery name"
                />
                <HardShadow style={[r.button, { width: 64 }]} disabled={!draft.trim() || busy} onPress={() => submitName(line)}>
                  <Text style={r.buttonText}>File</Text>
                </HardShadow>
              </View>
            ) : (
              <View style={r.chipRow}>
                {choice && "itemName" in choice ? (
                  <Pressable style={[r.chip, r.chipOn]} disabled={busy} onPress={() => onSort([{ line, choice }])} aria-label={`File as ${choice.itemName}`}>
                    <Text style={r.chipText}>✓ {choice.itemName}</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  style={[r.chip, choice && "notFood" in choice && r.chipOn]}
                  disabled={busy}
                  onPress={() => onSort([{ line, choice: { notFood: true } }])}
                  aria-label="Not food"
                >
                  <Text style={r.chipText}>{choice && "notFood" in choice ? "✓ " : ""}Not food</Text>
                </Pressable>
                <Pressable
                  style={r.chip}
                  disabled={busy}
                  onPress={() => {
                    setNaming(line.id);
                    setDraft(choice && "itemName" in choice ? choice.itemName : "");
                  }}
                  aria-label="Name it yourself"
                >
                  <Text style={r.chipText}>Other…</Text>
                </Pressable>
              </View>
            )}
          </View>
        );
      })}
      {suggested.length > 1 ? (
        <HardShadow style={[r.button, busy && r.buttonQuiet]} disabled={busy} onPress={() => onSort(suggested)} haptic="medium">
          <Text style={busy ? r.buttonQuietText : r.buttonText}>File {suggested.length} as ticked</Text>
        </HardShadow>
      ) : null}
    </HardShadow>
  );
}
