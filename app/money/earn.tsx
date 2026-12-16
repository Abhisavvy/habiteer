import { useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { HardShadow } from "@/components/HardShadow";
import { BackButton } from "@/components/BackButton";
import { theme } from "@/constants/theme";
import { moneyToday } from "@/features/money/ui/balance";
import { formatRupees } from "@/features/money/ui/derived";
import { formatMonth } from "@/features/money/ui/describe";
import { monthBounds, receivedByCategory } from "@/features/money/ui/insights";
import { distinctColors, earnParts, shares } from "@/features/money/ui/shares";
import { useMoneyUnit } from "@/features/money/ui/viewStore";
import { useCategoriesQuery, useRangeQuery } from "@/features/money/ui/useMoney";
import { MonthSwitcher } from "@/features/money/ui/components/MonthSwitcher";
import { UnitToggle } from "@/features/money/ui/components/UnitToggle";
import { ShareBar } from "@/features/money/ui/components/ShareBar";
import { ShareRows, type ShareRow } from "@/features/money/ui/components/ShareRows";
import { m } from "@/features/money/ui/components/styles";
import { PaperBackground } from "@/components/PaperBackground";

const OTHER = "#9A93A8";

/**
 * Earn overview (PLAN-category-share.md): the month's money in by category,
 * in rupees or as a share. Refunds came off spending, so they stand apart;
 * transfers between your own accounts aren't money in.
 */
export default function EarnScreen() {
  const params = useLocalSearchParams<{ month?: string }>();
  const thisMonth = moneyToday().slice(0, 7);
  const [month, setMonth] = useState(params.month && params.month <= thisMonth ? params.month : thisMonth);
  const b = monthBounds(month);
  const rowsQ = useRangeQuery(b.start, b.end);
  const catsQ = useCategoriesQuery();
  const unit = useMoneyUnit((s) => s.unit);

  const cats = catsQ.data ?? [];
  const { rows: moneyIn, refunds } = earnParts(receivedByCategory(rowsQ.data ?? [], cats));
  const parts = shares(moneyIn.map((r) => ({ key: r.key, paise: r.paise })));
  const colors = distinctColors(
    moneyIn.map((r) =>
      r.kind === "unsorted" ? theme.color.ember : r.key === "other" ? OTHER : cats.find((c) => c.id === r.key)?.color ?? theme.color.success,
    ),
  );
  const list: ShareRow[] = moneyIn.map((r, i) => {
    const unsorted = r.kind === "unsorted";
    return {
      ...parts[i],
      name: r.name,
      credit: true,
      color: colors[i],
      sub: `${r.payments} payment${r.payments === 1 ? "" : "s"}`,
      onPress: unsorted
        ? () => router.push("/money/sort")
        : r.key === "other"
          ? undefined
          : () => router.push({ pathname: "/money/all", params: { month, category: r.key } }),
    };
  });
  const total = moneyIn.reduce((s, r) => s + r.paise, 0);

  return (
    <View style={m.root}>
      <PaperBackground id="earn-bg" />
      <ScrollView contentContainerStyle={m.scroll}>
        <View style={m.headerRow}>
          <BackButton fallback="/money" />
          <Text style={m.title}>Money in</Text>
          <MonthSwitcher month={month} latest={thisMonth} onChange={setMonth} />
        </View>
        {rowsQ.isLoading || catsQ.isLoading ? <ActivityIndicator style={{ marginTop: 20 }} /> : null}
        {rowsQ.error || catsQ.error ? <Text style={m.error}>Couldn't load {formatMonth(month)}. Go back and try again.</Text> : null}
        {!rowsQ.isLoading && !catsQ.isLoading && !rowsQ.error && !catsQ.error ? (
          <HardShadow style={m.card}>
            <View style={m.row}>
              <View>
                <Text style={m.label}>IN {formatMonth(month).toUpperCase()}</Text>
                <Text style={[m.big, { color: theme.color.success }]}>+{formatRupees(total, { whole: true })}</Text>
              </View>
              <UnitToggle />
            </View>
            {list.length ? (
              <>
                <ShareBar segments={list.map((r) => ({ key: r.key, pct: r.pct, color: r.color }))} />
                <ShareRows rows={list} unit={unit} />
              </>
            ) : (
              <Text style={m.muted}>No money in for {formatMonth(month)} yet. Salary counts once its SMS or statement line arrives.</Text>
            )}
            {refunds ? (
              <Text style={m.muted}>
                Refunds of {formatRupees(refunds.paise, { whole: true })} came off your spending, so they aren't counted here.
              </Text>
            ) : null}
          </HardShadow>
        ) : null}
      </ScrollView>
    </View>
  );
}
