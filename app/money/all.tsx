import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { BackButton } from "@/components/BackButton";
import { moneyToday } from "@/features/money/ui/balance";
import { formatRupees } from "@/features/money/ui/derived";
import { formatDay } from "@/features/money/ui/describe";
import { classify, filterPayments, monthBounds } from "@/features/money/ui/insights";
import { useCategoriesQuery, useRangeQuery } from "@/features/money/ui/useMoney";
import { MonthSwitcher } from "@/features/money/ui/components/MonthSwitcher";
import { PaymentRow } from "@/features/money/ui/components/PaymentRow";
import { m } from "@/features/money/ui/components/styles";
import { PaperBackground } from "@/components/PaperBackground";

type Params = { month?: string; day?: string; category?: string; q?: string; card?: string };

/**
 * Every payment in a month: search by payee or note, filter by day, category
 * (or unsorted) and card, account or cash. Opened from the Money tab's
 * charts with a filter already set.
 */
export default function AllPayments() {
  const p = useLocalSearchParams<Params>();
  const todayStr = moneyToday();
  const thisMonth = todayStr.slice(0, 7);
  const [month, setMonth] = useState(p.month && /^\d{4}-\d{2}$/.test(p.month) ? p.month : thisMonth);
  const [query, setQuery] = useState(p.q ?? "");
  const [day, setDay] = useState(p.day ?? "");
  const [categoryId, setCategoryId] = useState(p.category ?? "");
  const [instrument, setInstrument] = useState(p.card === "1" ? "card" : "");

  const b = monthBounds(month);
  const rowsQ = useRangeQuery(b.start, b.end);
  const catsQ = useCategoriesQuery();
  const cats = catsQ.data ?? [];
  const rows = rowsQ.data ?? [];

  const shown = useMemo(
    () => filterPayments(rows, { query, day: day || undefined, categoryId: categoryId || undefined, instrument: instrument || undefined }),
    [rows, query, day, categoryId, instrument],
  );
  const spent = shown.reduce((s, t) => s + classify(t, cats).spent, 0);
  const received = shown.reduce((s, t) => s + classify(t, cats).received, 0);
  const usedCats = cats.filter((c) => rows.some((t) => t.categoryId === c.id));

  const changeMonth = (next: string) => {
    setMonth(next);
    setDay("");
  };
  const chip = (on: boolean, text: string, press: () => void) => (
    <Pressable key={text} style={[m.chip, on && m.chipOn]} onPress={press}>
      <Text style={m.chipText}>{text}</Text>
    </Pressable>
  );

  return (
    <View style={m.root}>
      <PaperBackground id="payments-bg" />
      <ScrollView contentContainerStyle={m.scroll} keyboardShouldPersistTaps="handled">
        <View style={m.headerRow}>
          <BackButton fallback="/money" />
          <Text style={m.title}>Payments</Text>
          <MonthSwitcher month={month} latest={thisMonth} onChange={changeMonth} />
        </View>

        <TextInput
          style={m.input}
          value={query}
          onChangeText={setQuery}
          placeholder="Search payee or note"
          placeholderTextColor="rgba(36,27,51,0.4)"
          clearButtonMode="while-editing"
        />
        <View style={m.chipRow}>
          {day ? chip(true, `${formatDay(day, todayStr)} ✕`, () => setDay("")) : null}
          {chip(!categoryId, "All", () => setCategoryId(""))}
          {chip(categoryId === "unsorted", "Unsorted", () => setCategoryId(categoryId === "unsorted" ? "" : "unsorted"))}
          {usedCats.map((c) => chip(categoryId === c.id, c.name, () => setCategoryId(categoryId === c.id ? "" : c.id)))}
        </View>
        <View style={m.chipRow}>
          {chip(instrument === "card", "Card", () => setInstrument(instrument === "card" ? "" : "card"))}
          {chip(instrument === "account", "Account", () => setInstrument(instrument === "account" ? "" : "account"))}
          {chip(instrument === "cash", "Cash", () => setInstrument(instrument === "cash" ? "" : "cash"))}
        </View>

        {rowsQ.isLoading || catsQ.isLoading ? (
          <ActivityIndicator style={{ marginTop: 20 }} />
        ) : rowsQ.error || catsQ.error ? (
          <Text style={m.error}>Couldn't load these payments. Go back and try again.</Text>
        ) : (
          <>
            <Text style={m.muted}>
              {shown.length} payment{shown.length === 1 ? "" : "s"} · {formatRupees(spent)} spent
              {received > 0 ? ` · +${formatRupees(received)} in` : ""}
            </Text>
            <View>
              {shown.map((t) => (
                <PaymentRow key={t.id} t={t} categories={cats} todayStr={todayStr} onPress={() => router.push(`/money/${t.id}`)} />
              ))}
            </View>
            {shown.length === 0 ? <Text style={[m.muted, { textAlign: "center" }]}>No payments match.</Text> : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}
