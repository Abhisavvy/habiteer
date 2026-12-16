import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { HardShadow } from "@/components/HardShadow";
import { BackButton } from "@/components/BackButton";
import { theme } from "@/constants/theme";
import { moneyToday } from "@/features/money/ui/balance";
import { categoriesFor, formatRupees } from "@/features/money/ui/derived";
import { addDays, formatDay, parseRupeesInput, validDay } from "@/features/money/ui/describe";
import { useAddManual, useCategoriesQuery, useTransactionQuery, useUpdateManual } from "@/features/money/ui/useMoney";
import { m } from "@/features/money/ui/components/styles";
import { PaperBackground } from "@/components/PaperBackground";
import { goBack } from "@/features/navigation/goBack";

/**
 * Add a cash payment, or edit one (`?id=`). Bank payments never come here:
 * their amounts and dates are the bank's (PLAN-money-insights.md §4).
 */
export default function AddCashPayment() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editing = typeof id === "string" && id.length > 0;
  const todayStr = moneyToday();
  const existingQ = useTransactionQuery(editing ? id : "");
  const catsQ = useCategoriesQuery();
  const addM = useAddManual();
  const updateM = useUpdateManual();

  const [direction, setDirection] = useState<"debit" | "credit">("debit");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState(todayStr);
  const [payee, setPayee] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [loaded, setLoaded] = useState(!editing);

  const existing = editing ? existingQ.data : undefined;
  useEffect(() => {
    if (!existing || loaded) return;
    setDirection(existing.direction);
    setAmount(String(existing.amountPaise / 100));
    setDay(existing.occurredOn);
    setPayee(existing.payeeRaw);
    setCategoryId(existing.status === "confirmed" ? existing.categoryId : null);
    setNote(existing.note ?? "");
    setLoaded(true);
  }, [existing, loaded]);

  const paise = parseRupeesInput(amount);
  const dayOk = validDay(day, todayStr);
  const ready = paise !== null && dayOk && payee.trim().length > 0;
  const saving = addM.isPending || updateM.isPending;
  // Income only for money coming in (and first); the server refuses a debit in income too.
  const cats = categoriesFor(direction, catsQ.data ?? []);
  const pickDirection = (d: "debit" | "credit") => {
    setDirection(d);
    if (d === "debit" && (catsQ.data ?? []).some((c) => c.id === categoryId && c.kind === "income")) setCategoryId(null);
  };

  const save = () => {
    if (!ready || paise === null) return;
    const input = { direction, amountPaise: paise, occurredOn: day, payee: payee.trim(), categoryId, note };
    const done = { onSuccess: () => goBack("/money", router), onError: (e: Error) => Alert.alert("Couldn't save that", e.message) };
    if (editing) updateM.mutate({ id, m: input }, done);
    else addM.mutate(input, done);
  };

  if (editing && !loaded) return <View style={m.root}><ActivityIndicator style={{ marginTop: 80 }} /></View>;

  const dayChips = [
    { label: "Today", value: todayStr },
    { label: "Yesterday", value: addDays(todayStr, -1) },
    { label: formatDay(addDays(todayStr, -2), todayStr), value: addDays(todayStr, -2) },
  ];

  return (
    <View style={m.root}>
      <PaperBackground id="addpay-bg" />
      <ScrollView contentContainerStyle={m.scroll} keyboardShouldPersistTaps="handled">
        <View style={m.headerRow}>
          <BackButton fallback="/money" />
          <Text style={m.title}>{editing ? "Edit cash payment" : "Add cash payment"}</Text>
        </View>

        <HardShadow style={m.card}>
          <View style={m.chipRow}>
            {(["debit", "credit"] as const).map((d) => (
              <Pressable key={d} style={[m.chip, direction === d && m.chipOn]} onPress={() => pickDirection(d)}>
                <Text style={m.chipText}>{d === "debit" ? "I paid" : "I received"}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={m.label}>Amount (₹)</Text>
          <TextInput
            style={[m.input, { fontSize: 22, height: 52 }]}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="250"
            placeholderTextColor="rgba(36,27,51,0.35)"
            autoFocus={!editing}
          />
          {amount && paise === null ? <Text style={[m.muted, { color: theme.color.danger }]}>Enter an amount like 250 or 99.50.</Text> : null}
          {paise !== null ? <Text style={m.muted}>{formatRupees(paise)}</Text> : null}

          <Text style={m.label}>{direction === "debit" ? "Paid to" : "Received from"}</Text>
          <TextInput
            style={m.input}
            value={payee}
            onChangeText={setPayee}
            placeholder="Sabzi market, auto, chai stall"
            placeholderTextColor="rgba(36,27,51,0.35)"
            maxLength={80}
          />

          <Text style={m.label}>Date</Text>
          <View style={m.chipRow}>
            {dayChips.map((c) => (
              <Pressable key={c.value} style={[m.chip, day === c.value && m.chipOn]} onPress={() => setDay(c.value)}>
                <Text style={m.chipText}>{c.label}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            style={m.input}
            value={day}
            onChangeText={setDay}
            placeholder="YYYY-MM-DD"
            placeholderTextColor="rgba(36,27,51,0.35)"
            maxLength={10}
            autoCapitalize="none"
          />
          {!dayOk ? <Text style={[m.muted, { color: theme.color.danger }]}>Use a real date like {todayStr}, not in the future.</Text> : null}
        </HardShadow>

        <HardShadow style={m.card}>
          <Text style={m.h2}>Category</Text>
          <View style={m.chipRow}>
            {cats.map((c) => (
              <Pressable key={c.id} style={[m.chip, categoryId === c.id && m.chipOn]} onPress={() => setCategoryId(categoryId === c.id ? null : c.id)}>
                <Text style={m.chipText}>{c.name}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={m.muted}>Leave it blank to sort it later.</Text>
          <Text style={m.label}>Note</Text>
          <TextInput
            style={m.input}
            value={note}
            onChangeText={setNote}
            placeholder="Optional"
            placeholderTextColor="rgba(36,27,51,0.35)"
            maxLength={280}
          />
        </HardShadow>

        <HardShadow style={[m.primary, !ready && { opacity: 0.45 }]} disabled={!ready || saving} onPress={save} haptic="medium">
          <Text style={m.primaryText}>{saving ? "Saving…" : editing ? "Save changes" : "Add payment"}</Text>
        </HardShadow>
      </ScrollView>
    </View>
  );
}
