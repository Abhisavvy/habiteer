import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { useFocusEffect } from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import { HardShadow } from "@/components/HardShadow";
import { theme } from "@/constants/theme";
import { useAddAction } from "@/features/navigation/addAction";
import { formatRupees, monthSummary } from "@/features/money/ui/derived";
import { formatMonth } from "@/features/money/ui/describe";
import {
  bigPayments, cardSpend, dailySpend, monthBounds, monthTotals, paceVsLastMonth, receivedByCategory, shiftMonth, topPayees,
} from "@/features/money/ui/insights";
import { useBudgetsQuery, useCategoriesQuery, useInboxCountQuery, useRangeQuery } from "@/features/money/ui/useMoney";
import { budgetPace, budgetTotals, isCapBudget } from "@/features/money/goals/derived";
import { useBankBalance } from "@/features/money/ui/useBalance";
import { distinctColors, shares, spendParts } from "@/features/money/ui/shares";
import { useMoneyUnit } from "@/features/money/ui/viewStore";
import { UnitToggle } from "@/features/money/ui/components/UnitToggle";
import { asOfLabel, moneyToday } from "@/features/money/ui/balance";
import { useBudgetStatusQuery } from "@/features/money/goals/useMoneyGoals";
import { useMarkInboxClear } from "@/features/quests/useQuests";
import { MonthSwitcher } from "@/features/money/ui/components/MonthSwitcher";
import { DayBars } from "@/features/money/ui/components/DayBars";
import { PaymentRow } from "@/features/money/ui/components/PaymentRow";
import { m } from "@/features/money/ui/components/styles";
import { PaperBackground } from "@/components/PaperBackground";

/** Payments of ₹2,000 or more are listed as big payments. */
const BIG_PAYMENT_PAISE = 200000;

/** Money tab totals read in whole rupees; payment rows (PaymentRow) keep paise. */
const rupees = (paise: number) => formatRupees(paise, { whole: true });

/**
 * Money tab: where the month's money went (PLAN-money-insights.md §5). Most
 * of it works before anything is sorted, because spending, days and payees
 * need no categories. The + adds a cash payment.
 */
/** Refunds in "Money in" read as context, not income. */
const MUTED_INK = "rgba(36,27,51,0.55)";

export default function MoneyTab() {
  const todayStr = moneyToday();
  const thisMonth = todayStr.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const b = monthBounds(month);
  const prevMonth = shiftMonth(month, -1);
  const bank = useBankBalance({ month });
  const unit = useMoneyUnit((s) => s.unit);
  const pb = monthBounds(prevMonth);

  const rowsQ = useRangeQuery(b.start, b.end);
  const prevQ = useRangeQuery(pb.start, pb.end);
  const countQ = useInboxCountQuery();
  const catsQ = useCategoriesQuery();
  const budgetsQ = useBudgetsQuery();
  const qc = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const statusQ = useBudgetStatusQuery(b.start);
  const markClear = useMarkInboxClear();
  // "Sort the loot": an empty inbox seen today counts (server re-checks it).
  const toSortNow = countQ.data;
  useEffect(() => {
    if (toSortNow === 0) markClear.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toSortNow]);

  const setAddHandler = useAddAction((s) => s.setHandler);
  useFocusEffect(
    useCallback(() => {
      return setAddHandler(() => router.push("/money/add"));
    }, [setAddHandler]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("money") });
    setRefreshing(false);
  };

  const rows = useMemo(() => rowsQ.data ?? [], [rowsQ.data]);
  const cats = useMemo(() => catsQ.data ?? [], [catsQ.data]);
  const isCurrent = month === thisMonth;
  const day = isCurrent ? Number(todayStr.slice(8, 10)) : b.days;
  // Every pass over the month's payments, once per data change rather than on
  // every render (pull-to-refresh, toasts, the + button). Review follow-ups.
  const { totals, pace, days, payees, big, byCategory, moneyIn, spendShares, shareOf, shareColor, onCard } = useMemo(() => {
    const totals = monthTotals(rows, cats);
    const pace = paceVsLastMonth(rows, prevQ.data ?? [], cats, day);
    const days = dailySpend(rows, month, cats);
    const payees = topPayees(rows, cats, 5);
    const big = bigPayments(rows, cats, BIG_PAYMENT_PAISE).slice(0, 5);
    const byCategory = monthSummary(rows, cats, budgetsQ.data ?? [], b.start);
    const moneyIn = receivedByCategory(rows, cats);
    const spendShares = shares(spendParts(byCategory));
    const shareOf = new Map(spendShares.map((x) => [x.key, x]));
    const colorOf = new Map(cats.map((c) => [c.id, c.color]));
    const shareColor = new Map(
      distinctColors(spendShares.map((x) => (x.key === "unsorted" ? theme.color.ember : colorOf.get(x.key) ?? theme.color.hero))).map(
        (color, i) => [spendShares[i].key, color],
      ),
    );
    const onCard = cardSpend(rows, cats);
    return { totals, pace, days, payees, big, byCategory, moneyIn, spendShares, shareOf, shareColor, onCard };
  }, [rows, cats, prevQ.data, budgetsQ.data, month, day, b.start]);
  const toSort = countQ.data ?? 0;
  const paceOf = (spentPaise: number, amountPaise: number) => budgetPace({ spentPaise, amountPaise, day, daysInMonth: b.days });
  const capBudget = statusQ.data?.find((x) => isCapBudget(x));
  const cardBudget = statusQ.data?.find((x) => x.instrument === "card");
  const allBudgets = budgetTotals(statusQ.data ?? [], totals.spent, day, b.days);
  const PACE_COLOR = { ok: theme.color.hero, warn: theme.color.gold, over: theme.color.danger } as const;
  const openAll = (params: Record<string, string>) => router.push({ pathname: "/money/all", params: { month, ...params } });

  const paceLine = (() => {
    if (pace.changePct === null) return null;
    const when = isCurrent ? `by ${Math.min(day, pb.days)} ${formatMonth(prevMonth, "short")}` : `in ${formatMonth(prevMonth, "short")}`;
    if (pace.changePct === 0) return `Same as ${when}`;
    return `${Math.abs(pace.changePct)}% ${pace.changePct > 0 ? "more" : "less"} than ${when}`;
  })();

  return (
    <View style={m.root}>
      <PaperBackground id="money-bg" />
      <ScrollView contentContainerStyle={m.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <View style={m.headerRow}>
          <Text style={m.title}>Money</Text>
          <MonthSwitcher month={month} latest={thisMonth} onChange={setMonth} />
        </View>

        {month === thisMonth && bank.balance ? (
          <HardShadow
            style={m.card}
            onPress={() => router.push("/money/balance")}
            aria-label={`In your bank, ${rupees(bank.balance.balancePaise)}`}
          >
            <View style={m.row}>
              <Text style={m.label}>IN YOUR BANK · ENDING {bank.balance.known.last4}</Text>
              <Text style={m.link}>›</Text>
            </View>
            <Text style={m.big}>{rupees(bank.balance.balancePaise)}</Text>
            <Text style={m.muted}>
              From {asOfLabel(bank.balance.known, bank.todayIST)}, plus {bank.balance.since.length} payment
              {bank.balance.since.length === 1 ? "" : "s"} since.
            </Text>
          </HardShadow>
        ) : null}
        {month !== thisMonth && bank.monthEnd ? (
          <HardShadow
            style={m.card}
            onPress={() => router.push("/money/balance")}
            aria-label={`In your bank at the end of ${formatMonth(month)}, ${rupees(bank.monthEnd.balancePaise)}`}
          >
            <View style={m.row}>
              <Text style={m.label}>IN YOUR BANK · END OF {formatMonth(month).toUpperCase()}</Text>
              <Text style={m.link}>›</Text>
            </View>
            <Text style={m.big}>{rupees(bank.monthEnd.balancePaise)}</Text>
          </HardShadow>
        ) : null}

        {toSort > 0 ? (
          <HardShadow style={[m.card, { backgroundColor: theme.color.gold }]} onPress={() => router.push("/money/sort")} aria-label="Sort payments">
            <View style={m.row}>
              <Text style={m.buttonText}>{toSort} payment{toSort === 1 ? "" : "s"} to sort</Text>
              <Text style={m.buttonText}>Sort ›</Text>
            </View>
          </HardShadow>
        ) : null}

        {rowsQ.isLoading || catsQ.isLoading ? (
          <ActivityIndicator style={{ marginTop: 20 }} />
        ) : rowsQ.error || catsQ.error ? (
          <Text style={m.error}>Couldn't load {formatMonth(month)}. Pull to retry.</Text>
        ) : (
          <>
            <HardShadow style={m.card}>
              <Text style={m.label}>Spent in {formatMonth(month)}</Text>
              <Text style={m.big}>{rupees(totals.spent)}</Text>
              {paceLine ? (
                <Text style={[m.body, { color: (pace.changePct ?? 0) > 0 ? theme.color.danger : theme.color.success }]}>{paceLine}</Text>
              ) : null}
              <View style={[m.row, { marginTop: 4 }]}>
                <View>
                  <Text style={m.label}>Received</Text>
                  <Text style={[m.amount, m.credit]}>{rupees(totals.received)}</Text>
                </View>
                <View>
                  <Text style={m.label}>Saved</Text>
                  <Text style={m.amount}>{rupees(totals.saved)}</Text>
                </View>
                <View>
                  <Text style={m.label}>Payments</Text>
                  <Text style={m.amount}>{totals.payments}</Text>
                </View>
              </View>
              {totals.unsorted > 0 ? (
                <Text style={m.muted}>{rupees(totals.unsorted)} of the spending is still unsorted.</Text>
              ) : null}
              {capBudget ? (() => {
                const p = paceOf(totals.spent, capBudget.amountPaise);
                return (
                  <View style={{ gap: 4 }}>
                    <View style={m.track}>
                      <View style={[m.fill, { width: `${Math.min(100, p.usedPct)}%`, backgroundColor: PACE_COLOR[p.state] }]} />
                    </View>
                    <Text style={m.muted}>
                      {p.usedPct}% of your {rupees(capBudget.amountPaise)} budget{isCurrent ? `, ${p.pacePct}% of the month gone` : ""}.
                    </Text>
                  </View>
                );
              })() : null}
            </HardShadow>

            {allBudgets ? (
              <HardShadow style={m.card} onPress={() => router.push("/goals")} aria-label={`Total budget, ${rupees(allBudgets.spentInPaise)} of ${rupees(allBudgets.budgetedPaise)}`}>
                <View style={m.row}>
                  <Text style={m.h2}>🎯 Total budget</Text>
                  <Text style={[m.amount, allBudgets.state === "over" && { color: theme.color.danger }]}>
                    {rupees(allBudgets.spentInPaise)} / {rupees(allBudgets.budgetedPaise)}
                  </Text>
                </View>
                <View style={m.track}>
                  <View style={[m.fill, { width: `${Math.min(100, allBudgets.usedPct)}%`, backgroundColor: PACE_COLOR[allBudgets.state] }]} />
                </View>
                <Text style={m.muted}>
                  {allBudgets.usedPct}% used across {allBudgets.budgets} budget{allBudgets.budgets === 1 ? "" : "s"}
                  {isCurrent ? `, ${allBudgets.pacePct}% of the month gone` : ""}.
                </Text>
                {allBudgets.outsidePaise > 0 ? (
                  <View style={m.row}>
                    <Text style={m.body}>Spent outside any budget</Text>
                    <Text style={m.amount}>{rupees(allBudgets.outsidePaise)}</Text>
                  </View>
                ) : null}
                <Text style={m.muted}>Budgets and goals ›</Text>
              </HardShadow>
            ) : (
              <HardShadow style={m.card} onPress={() => router.push("/goals")} aria-label="Budgets and goals">
                <View style={m.row}>
                  <Text style={m.buttonText}>🎯 Budgets and goals</Text>
                  <Text style={m.buttonText}>›</Text>
                </View>
              </HardShadow>
            )}

            <HardShadow style={m.card}>
              <Text style={m.h2}>Day by day</Text>
              <DayBars
                days={days}
                todayIndex={isCurrent ? day - 1 : null}
                onPick={(i) => openAll({ day: `${month}-${String(i + 1).padStart(2, "0")}` })}
              />
            </HardShadow>

            {payees.length ? (
              <HardShadow style={m.card}>
                <Text style={m.h2}>Where it went</Text>
                {payees.map((p) => (
                  <Pressable key={p.ids[0]} style={m.row} onPress={() => openAll({ q: p.name })} aria-label={`${p.name}, ${rupees(p.spentPaise)}`}>
                    <View style={{ flex: 1 }}>
                      <Text style={m.body} numberOfLines={1}>{p.name}</Text>
                      <Text style={m.muted}>{p.payments} payment{p.payments === 1 ? "" : "s"}</Text>
                    </View>
                    <Text style={m.amount}>{rupees(p.spentPaise)}</Text>
                  </Pressable>
                ))}
              </HardShadow>
            ) : null}

            <HardShadow style={m.card}>
              <View style={m.row}>
                <Text style={[m.h2, { flex: 1 }]}>By category</Text>
                <UnitToggle />
              </View>
              {byCategory.rows.length === 0 ? <Text style={m.muted}>Nothing sorted in {formatMonth(month)} yet.</Text> : null}
              {byCategory.rows.map((r) => {
                const p = r.budgetPaise > 0 ? paceOf(r.spentPaise, r.budgetPaise) : null;
                const over = p?.state === "over";
                const pct = p ? Math.min(1, p.usedPct / 100) : 0;
                const share = shareOf.get(r.categoryId);
                if (unit === "percent") {
                  return (
                    <Pressable key={r.categoryId} style={{ gap: 4 }} onPress={() => openAll({ category: r.categoryId })}>
                      <View style={m.row}>
                        <Text style={m.body} numberOfLines={1}>{r.name}</Text>
                        <Text style={m.amount}>
                          {share?.label ?? "0%"}
                          <Text style={m.muted}>  {rupees(r.spentPaise)}</Text>
                        </Text>
                      </View>
                      <View style={m.track}>
                        <View style={[m.fill, { width: `${share?.pct ?? 0}%`, backgroundColor: shareColor.get(r.categoryId) ?? theme.color.hero }]} />
                      </View>
                    </Pressable>
                  );
                }
                return (
                  <Pressable key={r.categoryId} style={{ gap: 4 }} onPress={() => openAll({ category: r.categoryId })}>
                    <View style={m.row}>
                      <Text style={m.body} numberOfLines={1}>{r.name}</Text>
                      <Text style={[m.amount, over && { color: theme.color.danger }]}>
                        {rupees(r.spentPaise)}
                        {r.budgetPaise > 0 ? ` / ${rupees(r.budgetPaise)}` : ""}
                      </Text>
                    </View>
                    {r.budgetPaise > 0 ? (
                      <View style={m.track}>
                        <View style={[m.fill, { width: `${pct * 100}%`, backgroundColor: PACE_COLOR[p?.state ?? "ok"] }]} />
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
              {totals.unsorted > 0 ? (
                <Pressable style={m.row} onPress={() => router.push("/money/sort")}>
                  <Text style={[m.body, { color: theme.color.ember }]}>Unsorted</Text>
                  <Text style={[m.amount, { color: theme.color.ember }]}>
                    {unit === "percent" ? `${shareOf.get("unsorted")?.label ?? ""}  ` : ""}
                    {rupees(totals.unsorted)} ›
                  </Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => router.push({ pathname: "/money/spend", params: { month } })} aria-label="Spending overview">
                <Text style={m.link}>Spending overview ›</Text>
              </Pressable>
            </HardShadow>

            {onCard.payments || cardBudget ? (
              <HardShadow style={m.card} onPress={() => openAll({ card: "1" })} aria-label={`On your card, ${rupees(onCard.spentPaise)}`}>
                <View style={m.row}>
                  <Text style={m.h2}>On your card</Text>
                  <Text style={m.amount}>{rupees(onCard.spentPaise)}</Text>
                </View>
                <Text style={m.muted}>
                  {onCard.cards.length ? `Card ending ${onCard.cards.join(", ")} · ` : ""}
                  {onCard.payments} payment{onCard.payments === 1 ? "" : "s"}. Already in the categories above, not extra.
                </Text>
                {cardBudget ? (() => {
                  const p = paceOf(onCard.spentPaise, cardBudget.amountPaise);
                  return (
                    <View style={{ gap: 4 }}>
                      <View style={m.track}>
                        <View style={[m.fill, { width: `${Math.min(100, p.usedPct)}%`, backgroundColor: PACE_COLOR[p.state] }]} />
                      </View>
                      <Text style={m.muted}>
                        {p.usedPct}% of your {rupees(cardBudget.amountPaise)} card budget{isCurrent ? `, ${p.pacePct}% of the month gone` : ""}.
                      </Text>
                    </View>
                  );
                })() : null}
                {onCard.byCategory.slice(0, 5).map((r) => (
                  <Pressable key={r.categoryId} style={m.row} onPress={() => openAll({ card: "1", category: r.categoryId })}>
                    <Text style={m.body} numberOfLines={1}>{r.name}</Text>
                    <Text style={m.amount}>{rupees(r.paise)}</Text>
                  </Pressable>
                ))}
                {onCard.unsortedPaise > 0 ? (
                  <Pressable style={m.row} onPress={() => openAll({ card: "1", category: "unsorted" })}>
                    <Text style={[m.body, { color: theme.color.ember }]}>Unsorted</Text>
                    <Text style={[m.amount, { color: theme.color.ember }]}>{rupees(onCard.unsortedPaise)} ›</Text>
                  </Pressable>
                ) : null}
              </HardShadow>
            ) : null}

            {moneyIn.length ? (
              <HardShadow style={m.card}>
                <Pressable style={m.row} onPress={() => router.push({ pathname: "/money/earn", params: { month } })} aria-label="Money in overview">
                  <Text style={m.h2}>Money in</Text>
                  <Text style={m.link}>Overview ›</Text>
                </Pressable>
                {moneyIn.map((r) => {
                  const refund = r.kind === "refund";
                  const unsorted = r.kind === "unsorted";
                  const onPress = refund
                    ? undefined
                    : unsorted
                      ? () => router.push("/money/sort")
                      : r.key === "other"
                        ? undefined
                        : () => openAll({ category: r.key });
                  return (
                    <Pressable key={r.key} style={m.row} disabled={!onPress} onPress={onPress}>
                      <Text style={[m.body, unsorted && { color: theme.color.ember }, refund && { color: MUTED_INK }]} numberOfLines={1}>
                        {r.name}
                        {r.payments > 1 ? ` · ${r.payments}` : ""}
                      </Text>
                      <Text style={[m.amount, !refund && !unsorted && m.credit, unsorted && { color: theme.color.ember }, refund && { color: MUTED_INK }]}>
                        +{rupees(r.paise)}
                        {unsorted ? " ›" : ""}
                      </Text>
                    </Pressable>
                  );
                })}
                {moneyIn.some((r) => r.kind === "refund") ? (
                  <Text style={m.muted}>Refunds already came off your spending, so they aren't in Received.</Text>
                ) : null}
              </HardShadow>
            ) : null}

            {big.length ? (
              <HardShadow style={m.card}>
                <Text style={m.h2}>Big payments (₹2,000 and up)</Text>
                <View>
                  {big.map((t) => (
                    <PaymentRow key={t.id} t={t} categories={cats} todayStr={todayStr} onPress={() => router.push(`/money/${t.id}`)} />
                  ))}
                </View>
              </HardShadow>
            ) : null}

            <HardShadow style={m.button} onPress={() => openAll({})} aria-label="All payments">
              <Text style={m.buttonText}>All payments in {formatMonth(month)} ›</Text>
            </HardShadow>
          </>
        )}
      </ScrollView>
    </View>
  );
}
