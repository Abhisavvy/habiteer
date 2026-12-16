import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { HardShadow } from "@/components/HardShadow";
import { BackButton } from "@/components/BackButton";
import { theme } from "@/constants/theme";
import { moneyToday } from "@/features/money/ui/balance";
import { formatRupees } from "@/features/money/ui/derived";
import { addDays, formatDay, parseRupeesInput } from "@/features/money/ui/describe";
import { shiftMonth, monthBounds } from "@/features/money/ui/insights";
import { useCategoriesQuery, useCreateCategory } from "@/features/money/ui/useMoney";
import { m } from "@/features/money/ui/components/styles";
import {
  useAddContribution, useArchiveSavingsGoal, useContributionsQuery, useDeleteContribution, useSaveSavingsGoal, useSavingsGoalsQuery,
} from "@/features/money/goals/useMoneyGoals";
import { PaperBackground } from "@/components/PaperBackground";
import { goBack } from "@/features/navigation/goBack";

/** Last day of the month `n` months from today: "in 6 months" means by the end of that month. */
const monthsAhead = (todayStr: string, n: number) => monthBounds(shiftMonth(todayStr.slice(0, 7), n)).end;

/**
 * Add or edit a savings goal (`?id=`). Progress comes from payments filed in
 * the chosen saving categories from the start date, plus amounts added here
 * (cash, or savings you already had).
 */
export default function SavingsEditor() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editing = typeof id === "string" && id.length > 0;
  const todayStr = moneyToday();
  const goalsQ = useSavingsGoalsQuery();
  const catsQ = useCategoriesQuery();
  const createCat = useCreateCategory();
  const save = useSaveSavingsGoal();
  const archive = useArchiveSavingsGoal();
  const contribQ = useContributionsQuery(editing ? id : "");
  const addContrib = useAddContribution();
  const delContrib = useDeleteContribution();

  const existing = editing ? goalsQ.data?.find((g) => g.id === id) : undefined;
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [targetOn, setTargetOn] = useState(monthsAhead(todayStr, 6));
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [newCat, setNewCat] = useState("");
  const [loaded, setLoaded] = useState(!editing);
  const [cAmount, setCAmount] = useState("");
  const [cNote, setCNote] = useState("");
  useEffect(() => {
    if (!existing || loaded) return;
    setName(existing.name);
    setTarget(String(existing.targetPaise / 100));
    setTargetOn(existing.targetOn);
    setCategoryIds(existing.categoryIds);
    setLoaded(true);
  }, [existing, loaded]);

  const savingCats = (catsQ.data ?? []).filter((c) => c.kind === "saving");
  const paise = parseRupeesInput(target);
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(targetOn) && addDays(targetOn, 0) === targetOn && targetOn >= todayStr;
  const ready = name.trim().length > 0 && paise !== null && dateOk;
  const cPaise = parseRupeesInput(cAmount);
  const fail = (what: string) => (e: Error) => Alert.alert(`Couldn't ${what}`, e.message);

  const onSave = () =>
    paise !== null &&
    save.mutate(
      { id: editing ? id : undefined, g: { name, targetPaise: paise, startsOn: existing?.startsOn ?? todayStr, targetOn, categoryIds } },
      { onSuccess: () => goBack("/goals", router), onError: fail("save the goal") },
    );
  const toggleCat = (cid: string) => setCategoryIds((ids) => (ids.includes(cid) ? ids.filter((x) => x !== cid) : [...ids, cid]));
  const onNewCat = () =>
    newCat.trim() &&
    createCat.mutate({ name: newCat.trim(), kind: "saving" }, {
      onSuccess: (c) => {
        setCategoryIds((ids) => [...ids, c.id]);
        setNewCat("");
      },
      onError: fail("add the category"),
    });
  const onArchive = () =>
    Alert.alert(`Close "${existing?.name}"?`, "It leaves your goals. Titles it earned stay.", [
      { text: "Keep it", style: "cancel" },
      { text: "Close it", style: "destructive", onPress: () => archive.mutate(id!, { onSuccess: () => goBack("/goals", router), onError: fail("close it") }) },
    ]);

  return (
    <View style={m.root}>
      <PaperBackground id="saving-bg" />
      <ScrollView contentContainerStyle={m.scroll} keyboardShouldPersistTaps="handled">
        <View style={m.headerRow}>
          <BackButton fallback="/goals" />
          <Text style={m.title}>{editing ? "Savings goal" : "New savings goal"}</Text>
        </View>

        <HardShadow style={m.card}>
          <Text style={m.label}>For</Text>
          <TextInput style={m.input} value={name} onChangeText={setName} placeholder="Goa trip, new laptop, emergency fund" placeholderTextColor="rgba(36,27,51,0.35)" maxLength={60} />
          <Text style={m.label}>Target (₹)</Text>
          <TextInput style={[m.input, { fontSize: 22, height: 52 }]} value={target} onChangeText={setTarget} keyboardType="decimal-pad" placeholder="100000" placeholderTextColor="rgba(36,27,51,0.35)" />
          {paise !== null ? <Text style={m.muted}>{formatRupees(paise)}</Text> : null}
          <Text style={m.label}>By</Text>
          <View style={m.chipRow}>
            {[3, 6, 12].map((n) => {
              const d = monthsAhead(todayStr, n);
              return (
                <Pressable key={n} style={[m.chip, targetOn === d && m.chipOn]} onPress={() => setTargetOn(d)}>
                  <Text style={m.chipText}>{n === 12 ? "1 year" : `${n} months`}</Text>
                </Pressable>
              );
            })}
          </View>
          <TextInput style={m.input} value={targetOn} onChangeText={setTargetOn} placeholder="YYYY-MM-DD" placeholderTextColor="rgba(36,27,51,0.35)" maxLength={10} autoCapitalize="none" />
          {dateOk ? <Text style={m.muted}>{formatDay(targetOn, todayStr)}</Text> : <Text style={[m.muted, { color: theme.color.danger }]}>Use a date from today on, like {monthsAhead(todayStr, 6)}.</Text>}
        </HardShadow>

        <HardShadow style={m.card}>
          <Text style={m.h2}>What counts toward it</Text>
          <Text style={m.muted}>Payments you sort into these saving categories, from {formatDay(existing?.startsOn ?? todayStr, todayStr)} on.</Text>
          <View style={m.chipRow}>
            {savingCats.map((c) => (
              <Pressable key={c.id} style={[m.chip, categoryIds.includes(c.id) && m.chipOn]} onPress={() => toggleCat(c.id)}>
                <Text style={m.chipText}>{c.name}</Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput style={[m.input, { flex: 1 }]} value={newCat} onChangeText={setNewCat} placeholder="New saving category, e.g. Trip fund" placeholderTextColor="rgba(36,27,51,0.35)" maxLength={30} />
            <HardShadow style={[m.primary, { width: 70 }]} disabled={!newCat.trim() || createCat.isPending} onPress={onNewCat}>
              <Text style={m.primaryText}>Add</Text>
            </HardShadow>
          </View>
        </HardShadow>

        <HardShadow style={[m.primary, !ready && { opacity: 0.45 }]} disabled={!ready || save.isPending} onPress={onSave} haptic="medium">
          <Text style={m.primaryText}>{save.isPending ? "Saving…" : editing ? "Save goal" : "Create goal"}</Text>
        </HardShadow>

        {editing ? (
          <>
            <HardShadow style={m.card}>
              <Text style={m.h2}>Amounts added by hand</Text>
              <Text style={m.muted}>Cash you set aside, or savings you already had when you started.</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <TextInput style={[m.input, { flex: 1 }]} value={cAmount} onChangeText={setCAmount} keyboardType="decimal-pad" placeholder="₹ amount" placeholderTextColor="rgba(36,27,51,0.35)" />
                <TextInput style={[m.input, { flex: 1.4 }]} value={cNote} onChangeText={setCNote} placeholder="Note (optional)" placeholderTextColor="rgba(36,27,51,0.35)" maxLength={140} />
              </View>
              <HardShadow
                style={[m.primary, cPaise === null && { opacity: 0.45 }]}
                disabled={cPaise === null || addContrib.isPending}
                onPress={() =>
                  cPaise !== null &&
                  addContrib.mutate(
                    { goalId: id!, c: { amountPaise: cPaise, on: todayStr, note: cNote } },
                    { onSuccess: () => (setCAmount(""), setCNote("")), onError: fail("add that") },
                  )
                }
              >
                <Text style={m.primaryText}>Add amount</Text>
              </HardShadow>
              {(contribQ.data ?? []).map((c) => (
                <View key={c.id} style={m.row}>
                  <Text style={[m.muted, { flex: 1 }]}>{formatDay(c.on, todayStr)}{c.note ? ` · ${c.note}` : ""}</Text>
                  <Text style={m.amount}>{formatRupees(c.amountPaise)}</Text>
                  <Pressable onPress={() => delContrib.mutate(c.id, { onError: fail("remove that") })} hitSlop={8} aria-label="Remove amount">
                    <Text style={[m.link, { color: theme.color.danger }]}>✕</Text>
                  </Pressable>
                </View>
              ))}
            </HardShadow>
            <HardShadow style={[m.button, { backgroundColor: "#fff" }]} disabled={archive.isPending} onPress={onArchive}>
              <Text style={m.buttonText}>Close this goal</Text>
            </HardShadow>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
