import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { HardShadow } from "@/components/HardShadow";
import { BackButton } from "@/components/BackButton";
import { Modal } from "@/components/Modal";
import { CoinBadge } from "@/components/CoinBadge";
import { theme } from "@/constants/theme";
import { BUDGET_PLEDGE_STAKE_MAX } from "@/features/gamification/constants";
import { useCoinBalanceQuery, useCompletionsQuery } from "@/features/completions/useCompletions";
import { useGoalsQuery } from "@/features/goals/useGoals";
import { goalStatus } from "@/features/goals/derived";
import { useTrackablesQuery } from "@/features/trackables/useTrackables";
import { titleFor } from "@/features/cosmetics/catalog";
import { today } from "@/features/trackables/today";
import { moneyToday } from "@/features/money/ui/balance";
import { formatRupees } from "@/features/money/ui/derived";
import { formatDay, formatMonth } from "@/features/money/ui/describe";
import { monthBounds } from "@/features/money/ui/insights";
import { useCategoriesQuery } from "@/features/money/ui/useMoney";
import { m } from "@/features/money/ui/components/styles";
import { budgetLabel, budgetPace, milestonesReached, pledgeMonths, pledgePreview, savingsPlan, type BudgetState } from "@/features/money/goals/derived";
import type { BudgetStatus, PledgeCheck } from "@/features/money/goals/api";
import {
  useBudgetPledgesQuery, useBudgetStatusQuery, useCreateBudgetPledge, usePledgeChecks, useSavingsChecks, useSavingsGoalsQuery,
} from "@/features/money/goals/useMoneyGoals";
import { PaperBackground } from "@/components/PaperBackground";

const STAKES = [10, 25, 50, 100, BUDGET_PLEDGE_STAKE_MAX];
const STATE_COLOR: Record<BudgetState, string> = { ok: theme.color.success, warn: theme.color.gold, over: theme.color.danger };

/**
 * Goals (PLAN-goals.md): this month's budgets with their pace, coin pledges on
 * a budget, savings goals with what they need per month, and habit pledges.
 * Opening it settles budget pledges and checks savings milestones (lazily, like
 * the league), so payouts and titles land here.
 */
export default function Goals() {
  // Two days: money goals run on India's day, habit pledges on the UTC day their completions use.
  const todayStr = moneyToday();
  const habitToday = today();
  const month = todayStr.slice(0, 7);
  const b = monthBounds(month);
  const day = Number(todayStr.slice(8, 10));

  const budgetsQ = useBudgetStatusQuery(b.start);
  const pledgesQ = useBudgetPledgesQuery();
  const savingsQ = useSavingsGoalsQuery();
  const catsQ = useCategoriesQuery();
  const coinsQ = useCoinBalanceQuery();
  const habitGoalsQ = useGoalsQuery();
  const trackablesQ = useTrackablesQuery();
  const completionsQ = useCompletionsQuery();
  const createPledge = useCreateBudgetPledge();

  const pledges = pledgesQ.data ?? [];
  const activePledges = pledges.filter((p) => p.state === "active");
  const pledgeChecks = usePledgeChecks(activePledges.map((p) => p.id));
  const savings = savingsQ.data ?? [];
  const savingsChecks = useSavingsChecks(savings.map((g) => g.id));
  const [staking, setStaking] = useState<BudgetStatus | null>(null);

  const labelOf = (b: { categoryId: string | null; instrument: "card" | null }) =>
    budgetLabel(b, (id) => catsQ.data?.find((c) => c.id === id)?.name ?? "Budget");
  const openMonths = pledgeMonths(todayStr).filter((mo) => !pledges.some((p) => p.month.startsWith(mo)));
  const newTitles = savingsChecks.flatMap((q) => q.data?.titlesGranted ?? []);
  const paidNow = pledgeChecks.reduce((s, q) => s + (q.data?.payout ?? 0) + (q.data?.bonus ?? 0), 0);
  const habitPledges = (habitGoalsQ.data ?? []).filter((g) => g.state === "active");

  return (
    <View style={m.root}>
      <PaperBackground id="goals-bg" />
      <ScrollView contentContainerStyle={m.scroll}>
        <View style={m.headerRow}>
          <BackButton fallback="/money" />
          <Text style={m.title}>Goals</Text>
          <CoinBadge value={coinsQ.data ?? 0} />
        </View>

        {paidNow > 0 ? (
          <HardShadow style={[m.card, { backgroundColor: theme.color.success }]}>
            <Text style={[m.buttonText, { color: theme.on.success }]}>+{paidNow} coins back from your budget pledge.</Text>
          </HardShadow>
        ) : null}
        {newTitles.length ? (
          <HardShadow style={[m.card, { backgroundColor: theme.color.gold }]} onPress={() => router.push("/cosmetics")}>
            <Text style={m.buttonText}>New title: {newTitles.map((t) => titleFor(t)?.label ?? t).join(", ")}. Equip it ›</Text>
          </HardShadow>
        ) : null}

        <View style={m.row}>
          <Text style={m.h2}>Budgets · {formatMonth(month)}</Text>
          <Pressable onPress={() => router.push("/goals/budget")}>
            <Text style={m.link}>+ Add budget</Text>
          </Pressable>
        </View>
        {budgetsQ.isLoading ? <ActivityIndicator /> : null}
        {budgetsQ.data?.length === 0 ? (
          <Text style={m.muted}>No budgets yet. A budget shows how this month is going against what you planned to spend.</Text>
        ) : null}
        {(budgetsQ.data ?? []).map((bs) => {
          const pace = budgetPace({ spentPaise: bs.spentPaise, amountPaise: bs.amountPaise, day, daysInMonth: b.days });
          const pledge = pledges.find((p) => p.budgetId === bs.id && p.month.startsWith(month));
          const check = pledge ? pledgeChecks[activePledges.findIndex((p) => p.id === pledge.id)]?.data : undefined;
          const nextPledge = pledges.find((p) => p.budgetId === bs.id && p.month > b.start);
          return (
            <HardShadow key={bs.id} style={m.card} onPress={() => router.push({ pathname: "/goals/budget", params: { id: bs.id } })}>
              <View style={m.row}>
                <Text style={m.body}>{labelOf(bs)}</Text>
                <Text style={[m.amount, { color: pace.state === "ok" ? theme.color.ink : STATE_COLOR[pace.state] }]}>
                  {formatRupees(Math.max(0, bs.spentPaise))} / {formatRupees(bs.amountPaise)}
                </Text>
              </View>
              <PaceBar usedPct={pace.usedPct} pacePct={pace.pacePct} state={pace.state} />
              <Text style={m.muted}>
                {pace.state === "over"
                  ? `Over by ${formatRupees(bs.spentPaise - bs.amountPaise)}.`
                  : `${formatRupees(bs.amountPaise - Math.max(0, bs.spentPaise))} left · ${pace.usedPct}% used, ${pace.pacePct}% of the month gone.`}
              </Text>
              {pledge ? <PledgeLine stake={pledge.stakedCoins} banked={check?.banked ?? pledge.checkpointsBanked} state={check?.state ?? pledge.state} check={check} /> : null}
              {nextPledge ? <Text style={m.muted}>🪙 {nextPledge.stakedCoins} staked on {formatMonth(nextPledge.month.slice(0, 7))}.</Text> : null}
              {/* Pledges copy a category; a card budget can't carry one yet (PLAN-card-budget.md). */}
              {!pledge && !nextPledge && openMonths.length && !bs.instrument ? (
                <Pressable onPress={() => setStaking(bs)} hitSlop={6}>
                  <Text style={m.link}>Stake coins on keeping it ›</Text>
                </Pressable>
              ) : null}
            </HardShadow>
          );
        })}

        <View style={m.row}>
          <Text style={m.h2}>Savings</Text>
          <Pressable onPress={() => router.push("/goals/saving")}>
            <Text style={m.link}>+ Add savings goal</Text>
          </Pressable>
        </View>
        {savings.length === 0 && !savingsQ.isLoading ? (
          <Text style={m.muted}>No savings goals yet. Set one for a trip, a gadget or an emergency fund, and see what it needs each month.</Text>
        ) : null}
        {savings.map((g, i) => {
          const saved = savingsChecks[i]?.data?.savedPaise;
          const plan = saved === undefined ? null : savingsPlan({ savedPaise: saved, targetPaise: g.targetPaise, startsOn: g.startsOn, targetOn: g.targetOn, today: todayStr });
          return (
            <HardShadow key={g.id} style={m.card} onPress={() => router.push({ pathname: "/goals/saving", params: { id: g.id } })}>
              <View style={m.row}>
                <Text style={m.body}>{g.name}</Text>
                <Text style={m.amount}>{saved === undefined ? "…" : `${formatRupees(saved)} / ${formatRupees(g.targetPaise)}`}</Text>
              </View>
              {plan ? (
                <>
                  <View style={m.track}>
                    <View style={[m.fill, { width: `${plan.pct}%` }, plan.state === "behind" && { backgroundColor: theme.color.gold }]} />
                  </View>
                  <Text style={m.muted}>
                    {plan.state === "done"
                      ? "Done. 🎉"
                      : `${formatRupees(plan.perMonthPaise)} a month to make it by ${formatDay(g.targetOn, todayStr)}${plan.state === "behind" ? " · behind" : ""}.`}
                    {` ${"★".repeat(milestonesReached(plan.pct))}${"☆".repeat(4 - milestonesReached(plan.pct))}`}
                  </Text>
                </>
              ) : null}
            </HardShadow>
          );
        })}

        {habitPledges.length ? (
          <>
            <Text style={m.h2}>Habit pledges</Text>
            {habitPledges.map((g) => {
              const t = trackablesQ.data?.find((x) => x.id === g.trackableId);
              const st = goalStatus(g, completionsQ.data ?? [], habitToday);
              return (
                <HardShadow key={g.id} style={m.card} onPress={() => router.dismissTo("/(tabs)")}>
                  <View style={m.row}>
                    <Text style={m.body}>{t ? `${t.emoji} ${t.name}` : "Habit"}</Text>
                    <Text style={m.amount}>{st.progress} / {g.targetCount}</Text>
                  </View>
                  <Text style={m.muted}>
                    🪙 {g.stakedCoins} staked · ends {formatDay(g.endsOn, habitToday)} · {st.onPace ? "on pace" : "behind pace"}
                  </Text>
                </HardShadow>
              );
            })}
          </>
        ) : null}
      </ScrollView>

      {staking ? (
        <Modal visible variant="sheet" onRequestClose={() => setStaking(null)}>
          <PledgeSheet
            budgetLabel={labelOf(staking)}
            amountPaise={staking.amountPaise}
            months={openMonths}
            balance={coinsQ.data ?? 0}
            busy={createPledge.isPending}
            onCancel={() => setStaking(null)}
            onConfirm={(mo, stake) =>
              createPledge.mutate(
                { budgetId: staking.id, month: `${mo}-01`, stake },
                { onSuccess: () => setStaking(null), onError: (e: Error) => Alert.alert("Couldn't stake that", e.message) },
              )
            }
          />
        </Modal>
      ) : null}
    </View>
  );
}

/** Spending as a bar, with a tick where the month's pace is. */
function PaceBar({ usedPct, pacePct, state }: { usedPct: number; pacePct: number; state: BudgetState }) {
  return (
    <View>
      <View style={m.track}>
        <View style={[m.fill, { width: `${Math.min(100, usedPct)}%`, backgroundColor: STATE_COLOR[state] }]} />
      </View>
      <View style={{ position: "absolute", left: `${Math.min(100, pacePct)}%`, top: -3, width: 2, height: 14, backgroundColor: theme.color.ink }} />
    </View>
  );
}

function PledgeLine({ stake, banked, state, check }: { stake: number; banked: number; state: string; check?: PledgeCheck }) {
  if (state === "kept") return <Text style={m.muted}>🪙 Pledge kept: {stake} back plus the bonus.</Text>;
  if (state === "forfeited") return <Text style={m.muted}>🪙 Pledge missed. {banked} of 4 checkpoints paid.</Text>;
  const weeks = check?.checkpoints.map((c) => (c.onPace === null ? "·" : c.onPace ? "✓" : "✗")).join(" ") ?? "";
  return (
    <Text style={m.muted}>
      🪙 {stake} staked · weeks {weeks} · {banked} of 4 paid back
    </Text>
  );
}

function PledgeSheet({
  budgetLabel, amountPaise, months, balance, busy, onCancel, onConfirm,
}: {
  budgetLabel: string;
  amountPaise: number;
  months: string[];
  balance: number;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (month: string, stake: number) => void;
}) {
  const [mo, setMo] = useState(months[0]);
  const [stake, setStake] = useState(STAKES.find((s) => s <= balance) ?? STAKES[0]);
  const p = pledgePreview(stake);
  const can = stake <= balance;
  return (
    <View style={{ gap: 12 }}>
      <Text style={m.title}>Stake coins on {budgetLabel}</Text>
      <Text style={m.body}>Keep it under {formatRupees(amountPaise)} for the month.</Text>
      <View style={m.chipRow}>
        {months.map((x) => (
          <Pressable key={x} style={[m.chip, mo === x && m.chipOn]} onPress={() => setMo(x)}>
            <Text style={m.chipText}>{formatMonth(x)}</Text>
          </Pressable>
        ))}
      </View>
      <View style={m.chipRow}>
        {STAKES.map((s) => (
          <Pressable key={s} style={[m.chip, stake === s && m.chipOn, s > balance && { opacity: 0.35 }]} disabled={s > balance} onPress={() => setStake(s)}>
            <Text style={m.chipText}>🪙 {s}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={m.muted}>
        Each week you're on pace by the 7th, 14th and 21st pays {p.perWeek} back. Keeping the month pays the rest ({p.atMonthEnd}) plus a {p.bonus}-coin bonus: {p.best} in all. Go over and the unpaid part is lost.
      </Text>
      <Text style={m.muted}>One pledge a month. You have 🪙 {balance}.</Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <HardShadow style={[m.button, { flex: 1, backgroundColor: "#fff" }]} onPress={onCancel}>
          <Text style={m.buttonText}>Not now</Text>
        </HardShadow>
        <HardShadow style={[m.primary, { flex: 1 }, !can && { opacity: 0.4 }]} disabled={!can || busy} onPress={() => onConfirm(mo, stake)} haptic="medium">
          <Text style={m.primaryText}>{busy ? "Staking…" : `Stake 🪙 ${stake}`}</Text>
        </HardShadow>
      </View>
    </View>
  );
}
