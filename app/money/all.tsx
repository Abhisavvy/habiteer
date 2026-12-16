import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View, type ListRenderItem } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { BackButton } from "@/components/BackButton";
import { moneyToday } from "@/features/money/ui/balance";
import { formatRupees } from "@/features/money/ui/derived";
import { formatDay } from "@/features/money/ui/describe";
import { categoryChips, classify, filterPayments, monthBounds } from "@/features/money/ui/insights";
import { useCategoriesQuery, useRangeQuery } from "@/features/money/ui/useMoney";
import { MonthSwitcher } from "@/features/money/ui/components/MonthSwitcher";
import { PaymentRow } from "@/features/money/ui/components/PaymentRow";
import { m } from "@/features/money/ui/components/styles";
import { PaperBackground } from "@/components/PaperBackground";

type Params = { month?: string; day?: string; category?: string; q?: string; card?: string };

/**
 * Every payment in a month: search by payee or note, filter by day, category
 * (or unsorted) and card, account or cash. Opened from the Money tab's
 * charts with a filter already set. A virtualised list (review follow-ups):
 * a month can hold hundreds of payments, and drawing them all at once made
 * every keystroke in the search box slow.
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
  const { spent, received } = useMemo(() => {
    let spent = 0;
    let received = 0;
    for (const t of shown) {
      const c = classify(t, cats);
      spent += c.spent;
      received += c.received;
    }
    return { spent, received };
  }, [shown, cats]);
  // Category chips start collapsed: the most-used few, then "+N more".
  const [allCats, setAllCats] = useState(false);
  const catChips = useMemo(
    () => categoryChips(rows, cats, { expanded: allCats, selectedId: categoryId || undefined }),
    [rows, cats, allCats, categoryId],
  );
  const loading = rowsQ.isLoading || catsQ.isLoading;
  const failed = !!(rowsQ.error || catsQ.error);
  type Row = (typeof shown)[number];
  const renderItem: ListRenderItem<Row> = useCallback(
    ({ item }) => <PaymentRow t={item} categories={cats} todayStr={todayStr} onPress={() => router.push(`/money/${item.id}`)} />,
    [cats, todayStr],
  );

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
      <FlatList
        data={loading || failed ? [] : shown}
        keyExtractor={(t) => t.id}
        renderItem={renderItem}
        initialNumToRender={20}
        windowSize={11}
        contentContainerStyle={m.scroll}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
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
              {catChips.shown.map((c) => chip(categoryId === c.id, c.name, () => setCategoryId(categoryId === c.id ? "" : c.id)))}
              {catChips.hidden > 0 ? chip(false, `+${catChips.hidden} more`, () => setAllCats(true)) : null}
              {allCats && catChips.collapsible ? chip(false, "Show less", () => setAllCats(false)) : null}
            </View>
            <View style={m.chipRow}>
              {chip(instrument === "card", "Card", () => setInstrument(instrument === "card" ? "" : "card"))}
              {chip(instrument === "account", "Account", () => setInstrument(instrument === "account" ? "" : "account"))}
              {chip(instrument === "cash", "Cash", () => setInstrument(instrument === "cash" ? "" : "cash"))}
            </View>
            {loading ? (
              <ActivityIndicator style={{ marginTop: 20 }} />
            ) : failed ? (
              <Text style={m.error}>Couldn't load these payments. Go back and try again.</Text>
            ) : (
              <Text style={m.muted}>
                {shown.length} payment{shown.length === 1 ? "" : "s"} · {formatRupees(spent)} spent
                {received > 0 ? ` · +${formatRupees(received)} in` : ""}
              </Text>
            )}
          </View>
        }
        ListEmptyComponent={loading || failed ? null : <Text style={[m.muted, { textAlign: "center" }]}>No payments match.</Text>}
      />
    </View>
  );
}
