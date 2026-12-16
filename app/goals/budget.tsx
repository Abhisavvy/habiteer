import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { HardShadow } from "@/components/HardShadow";
import { BackButton } from "@/components/BackButton";
import { theme } from "@/constants/theme";
import { moneyToday } from "@/features/money/ui/balance";
import { formatRupees } from "@/features/money/ui/derived";
import { parseRupeesInput } from "@/features/money/ui/describe";
import { useCategoriesQuery } from "@/features/money/ui/useMoney";
import { m } from "@/features/money/ui/components/styles";
import { useBudgetStatusQuery, useDeleteBudget, useSaveBudget } from "@/features/money/goals/useMoneyGoals";
import { budgetLabel } from "@/features/money/goals/derived";
import { PaperBackground } from "@/components/PaperBackground";
import { goBack } from "@/features/navigation/goBack";

/** Add or edit a monthly budget (`?id=`): one spending category, every card payment, or a cap on all spending. */
export default function BudgetEditor() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editing = typeof id === "string" && id.length > 0;
  const monthStart = `${moneyToday().slice(0, 7)}-01`;
  const statusQ = useBudgetStatusQuery(monthStart);
  const catsQ = useCategoriesQuery();
  const save = useSaveBudget();
  const remove = useDeleteBudget();

  const existing = editing ? statusQ.data?.find((b) => b.id === id) : undefined;
  // "all", "card" or a category id: what the budget covers.
  const [scope, setScope] = useState<string>("all");
  const [amount, setAmount] = useState("");
  const [loaded, setLoaded] = useState(!editing);
  useEffect(() => {
    if (!existing || loaded) return;
    setScope(existing.instrument === "card" ? "card" : existing.categoryId ?? "all");
    setAmount(String(existing.amountPaise / 100));
    setLoaded(true);
  }, [existing, loaded]);

  const cats = (catsQ.data ?? []).filter((c) => c.kind === "expense" || c.kind === "fixed");
  const keyOf = (b: { categoryId: string | null; instrument: "card" | null }) => (b.instrument === "card" ? "card" : b.categoryId ?? "all");
  const taken = new Set((statusQ.data ?? []).filter((b) => b.id !== id).map(keyOf));
  const paise = parseRupeesInput(amount);
  const categoryId = scope === "all" || scope === "card" ? null : scope;
  const instrument = scope === "card" ? "card" : null;
  const name = budgetLabel({ categoryId, instrument }, (cid) => cats.find((c) => c.id === cid)?.name ?? "Budget");
  const ready = paise !== null && !taken.has(scope);

  const onSave = () =>
    paise !== null &&
    save.mutate(
      { id: editing ? id : undefined, b: { name, categoryId, instrument, amountPaise: paise } },
      { onSuccess: () => goBack("/goals", router), onError: (e: Error) => Alert.alert("Couldn't save the budget", e.message) },
    );
  const onDelete = () =>
    Alert.alert(`Delete the ${name} budget?`, "Past pledges on it keep their record.", [
      { text: "Keep it", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => remove.mutate(id!, { onSuccess: () => goBack("/goals", router), onError: (e: Error) => Alert.alert("Couldn't delete it", e.message) }),
      },
    ]);

  return (
    <View style={m.root}>
      <PaperBackground id="budget-bg" />
      <ScrollView contentContainerStyle={m.scroll} keyboardShouldPersistTaps="handled">
        <View style={m.headerRow}>
          <BackButton fallback="/goals" />
          <Text style={m.title}>{editing ? "Edit budget" : "Add budget"}</Text>
        </View>

        <HardShadow style={m.card}>
          <Text style={m.label}>What it covers</Text>
          <View style={m.chipRow}>
            {[
              { key: "all", label: "All spending" },
              { key: "card", label: "Everything on the card" },
            ].map((o) => (
              <Pressable key={o.key} style={[m.chip, scope === o.key && m.chipOn, taken.has(o.key) && { opacity: 0.35 }]} disabled={taken.has(o.key)} onPress={() => setScope(o.key)}>
                <Text style={m.chipText}>{o.label}</Text>
              </Pressable>
            ))}
            {cats.map((c) => (
              <Pressable key={c.id} style={[m.chip, scope === c.id && m.chipOn, taken.has(c.id) && { opacity: 0.35 }]} disabled={taken.has(c.id)} onPress={() => setScope(c.id)}>
                <Text style={m.chipText}>{c.name}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={m.muted}>
            Greyed out ones already have a budget. A category budget counts payments once they're sorted into it. A card budget counts every card
            purchase as it arrives, whatever its category.
          </Text>

          <Text style={m.label}>Per month (₹)</Text>
          <TextInput
            style={[m.input, { fontSize: 22, height: 52 }]}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="8000"
            placeholderTextColor="rgba(36,27,51,0.35)"
          />
          {paise !== null ? <Text style={m.muted}>{formatRupees(paise)} a month, about {formatRupees(Math.round(paise / 30))} a day.</Text> : null}
        </HardShadow>

        <HardShadow style={[m.primary, !ready && { opacity: 0.45 }]} disabled={!ready || save.isPending} onPress={onSave} haptic="medium">
          <Text style={m.primaryText}>{save.isPending ? "Saving…" : editing ? "Save budget" : "Add budget"}</Text>
        </HardShadow>
        {editing ? (
          <HardShadow style={[m.button, { backgroundColor: theme.color.danger }]} disabled={remove.isPending} onPress={onDelete}>
            <Text style={[m.buttonText, { color: theme.on.danger }]}>Delete budget</Text>
          </HardShadow>
        ) : null}
      </ScrollView>
    </View>
  );
}
