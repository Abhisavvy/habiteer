import { useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { HardShadow } from "@/components/HardShadow";
import { BackButton } from "@/components/BackButton";
import { theme } from "@/constants/theme";
import { moneyToday } from "@/features/money/ui/balance";
import { formatRupees, monthSummary } from "@/features/money/ui/derived";
import { formatMonth } from "@/features/money/ui/describe";
import { monthBounds } from "@/features/money/ui/insights";
import { distinctColors, shares, spendCounts, spendParts } from "@/features/money/ui/shares";
import { useMoneyUnit } from "@/features/money/ui/viewStore";
import { useBudgetsQuery, useCategoriesQuery, useRangeQuery } from "@/features/money/ui/useMoney";
import { MonthSwitcher } from "@/features/money/ui/components/MonthSwitcher";
import { UnitToggle } from "@/features/money/ui/components/UnitToggle";
import { ShareBar } from "@/features/money/ui/components/ShareBar";
import { ShareRows, type ShareRow } from "@/features/money/ui/components/ShareRows";
import { m } from "@/features/money/ui/components/styles";
import { PaperBackground } from "@/components/PaperBackground";

/**
 * Spend overview (PLAN-category-share.md): the month's spending by category,
 * in rupees or as a share of the month. Unsorted spending is a row, so the
 * shares add up to 100%.
 */
export default function SpendScreen() {
  const params = useLocalSearchParams<{ month?: string }>();
  const thisMonth = moneyToday().slice(0, 7);
  const [month, setMonth] = useState(params.month && params.month <= thisMonth ? params.month : thisMonth);
  const b = monthBounds(month);
  const rowsQ = useRangeQuery(b.start, b.end);
  const catsQ = useCategoriesQuery();
  const budgetsQ = useBudgetsQuery();
  const unit = useMoneyUnit((s) => s.unit);

  const rows = rowsQ.data ?? [];
  const cats = catsQ.data ?? [];
  const summary = monthSummary(rows, cats, budgetsQ.data ?? [], b.start);
  const parts = shares(spendParts(summary));
  const counts = spendCounts(rows, cats);
  const colorOf = (key: string) => (key === "unsorted" ? theme.color.ember : cats.find((c) => c.id === key)?.color ?? theme.color.hero);
  const colors = distinctColors(parts.map((p) => colorOf(p.key)));
  const list: ShareRow[] = parts.map((p, i) => {
    const unsorted = p.key === "unsorted";
    const n = counts.get(p.key) ?? 0;
    return {
      ...p,
      name: unsorted ? "Unsorted" : summary.rows.find((r) => r.categoryId === p.key)?.name ?? "",
      color: colors[i],
      sub: unsorted ? "Sort them to file this" : `${n} payment${n === 1 ? "" : "s"}`,
      onPress: unsorted
        ? () => router.push("/money/sort")
        : () => router.push({ pathname: "/money/all", params: { month, category: p.key } }),
    };
  });
  const total = summary.totalPaise + summary.unsortedPaise;

  return (
    <View style={m.root}>
      <PaperBackground id="spend-bg" />
      <ScrollView contentContainerStyle={m.scroll}>
        <View style={m.headerRow}>
          <BackButton fallback="/money" />
          <Text style={m.title}>Spending</Text>
          <MonthSwitcher month={month} latest={thisMonth} onChange={setMonth} />
        </View>
        {rowsQ.isLoading || catsQ.isLoading ? <ActivityIndicator style={{ marginTop: 20 }} /> : null}
        {rowsQ.error || catsQ.error ? <Text style={m.error}>Couldn't load {formatMonth(month)}. Go back and try again.</Text> : null}
        {!rowsQ.isLoading && !catsQ.isLoading && !rowsQ.error && !catsQ.error ? (
          <HardShadow style={m.card}>
            <View style={m.row}>
              <View>
                <Text style={m.label}>SPENT IN {formatMonth(month).toUpperCase()}</Text>
                <Text style={m.big}>{formatRupees(total, { whole: true })}</Text>
              </View>
              <UnitToggle />
            </View>
            {list.length ? (
              <>
                <ShareBar segments={list.map((r) => ({ key: r.key, pct: r.pct, color: r.color }))} />
                <ShareRows rows={list} unit={unit} />
              </>
            ) : (
              <Text style={m.muted}>Nothing spent in {formatMonth(month)} yet.</Text>
            )}
          </HardShadow>
        ) : null}
      </ScrollView>
    </View>
  );
}
